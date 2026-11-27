import {
  canonicalizeUrl,
  computeItemUid,
  fetchJsonWithTimeout,
  isPublicHttpUrl,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from './base';

interface SteamSearchItem {
  id: number;
  name: string;
  tiny_image?: string;
}

interface SteamStoreSearchResponse {
  items?: SteamSearchItem[];
}

interface SteamAppDetailsData {
  name?: string;
  short_description?: string;
  about_the_game?: string;
  developers?: string[];
  publishers?: string[];
  genres?: Array<{ description?: string }>;
  release_date?: { coming_soon?: boolean; date?: string };
  price_overview?: { final_formatted?: string };
  is_free?: boolean;
  header_image?: string;
  screenshots?: Array<{ path_thumbnail?: string; path_full?: string }>;
}

interface SteamAppDetailsResponse {
  [appId: string]: {
    success?: boolean;
    data?: SteamAppDetailsData;
  };
}

function stripHtmlAndDecode(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n\n')
    .trim();
}

export interface ParsedSteamDetails {
  description: string;
  author?: string;
  publishedAt?: string;
  tags: string[];
  mediaUrls: string[];
  evidenceLevel: ContentItem['evidenceLevel'];
}

export function parseSteamAppDetails(
  appId: number,
  fallbackTitle: string,
  details?: SteamAppDetailsData,
): ParsedSteamDetails {
  const defaultHeader = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;
  if (!details) {
    return {
      description: `Steam 商店作品《${fallbackTitle}》（AppID ${appId}）。`,
      tags: ['Steam', '独立游戏'],
      mediaUrls: [defaultHeader],
      evidenceLevel: 'metadata_only',
    };
  }

  const shortDesc = stripHtmlAndDecode(details.short_description ?? '');
  const aboutDesc = stripHtmlAndDecode(details.about_the_game ?? '').slice(0, 700);
  const genres = (details.genres ?? [])
    .map((g) => g.description?.trim())
    .filter((g): g is string => Boolean(g));
  const dev = details.developers?.[0]?.trim() || details.publishers?.[0]?.trim();
  const releaseStr = details.release_date?.date?.trim();
  const priceStr = details.is_free ? '免费游玩' : details.price_overview?.final_formatted?.trim();

  const metaParts: string[] = [];
  if (dev) metaParts.push(`开发商：${dev}`);
  if (genres.length > 0) metaParts.push(`类型：${genres.slice(0, 3).join(' / ')}`);
  if (releaseStr) {
    metaParts.push(
      details.release_date?.coming_soon ? `预计发售：${releaseStr}` : `发售日期：${releaseStr}`,
    );
  }
  if (priceStr) metaParts.push(`定价：${priceStr}`);

  const paragraphs: string[] = [];
  if (shortDesc.length > 0) {
    paragraphs.push(shortDesc);
  }
  if (aboutDesc.length > shortDesc.length + 40 && !aboutDesc.startsWith(shortDesc.slice(0, 40))) {
    paragraphs.push(aboutDesc);
  }
  if (metaParts.length > 0) {
    paragraphs.push(`${metaParts.join('；')}。`);
  }

  const description =
    paragraphs.join('\n\n').trim() || `Steam 商店作品《${fallbackTitle}》（AppID ${appId}）。`;

  const mediaUrls: string[] = [];
  if (details.header_image && isPublicHttpUrl(details.header_image)) {
    mediaUrls.push(details.header_image);
  } else {
    mediaUrls.push(defaultHeader);
  }
  const firstShot = details.screenshots?.[0]?.path_thumbnail || details.screenshots?.[0]?.path_full;
  if (firstShot && isPublicHttpUrl(firstShot) && !mediaUrls.includes(firstShot)) {
    mediaUrls.push(firstShot);
  }

  const tags = Array.from(new Set(['Steam', ...genres.slice(0, 2), '独立游戏'])).slice(0, 4);
  const evidenceLevel: ContentItem['evidenceLevel'] =
    shortDesc.length >= 90 || description.length >= 220
      ? 'full_content'
      : shortDesc.length >= 35
        ? 'snippet'
        : 'metadata_only';

  return {
    description,
    author: dev,
    publishedAt: releaseStr,
    tags,
    mediaUrls,
    evidenceLevel,
  };
}

export class SteamConnector implements BaseConnector {
  readonly id = 'steam';
  readonly supportedDomains = ['游戏', '独立游戏', 'steam', '像素', '随缘'];
  readonly requiresApiKey = false;

  async explore(query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    const limit = Math.max(1, Math.min(budget, 6));
    const joined = [...query.topics, ...query.keywords].join(' ').toLowerCase();
    const isGameTopic = /(游戏|独立游戏|steam|像素|game|indie)/.test(joined);
    if (!isGameTopic && !query.isWildcard) {
      return [];
    }
    const term =
      query.keywords.find(
        (k) => !/^(steam|游戏|anime|动漫|番剧|新番)$/i.test(k) && !/动漫|番剧|新番/.test(k),
      ) ?? 'indie';
    const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=schinese&cc=US`;
    const data = await fetchJsonWithTimeout<SteamStoreSearchResponse>(url, 10_000);
    const now = new Date().toISOString();
    const candidates = (data.items ?? []).slice(0, limit);

    // Enrich each matched game with real Steam store details (Chinese description, genres, studio, screenshots)
    const enriched = await Promise.all(
      candidates.map(async (game): Promise<ContentItem> => {
        const canonicalUrl = canonicalizeUrl(`https://store.steampowered.com/app/${game.id}/`);
        const fallbackTitle = game.name.trim();
        let detailsData: SteamAppDetailsData | undefined;
        try {
          const detailUrl = `https://store.steampowered.com/api/appdetails?appids=${game.id}&l=schinese`;
          const detailRes = await fetchJsonWithTimeout<SteamAppDetailsResponse>(detailUrl, 6_500);
          const entry = detailRes?.[String(game.id)];
          if (entry?.success && entry.data) {
            detailsData = entry.data;
          }
        } catch {
          // Gracefully degrade to search metadata if appdetails is rate-limited
        }

        const parsed = parseSteamAppDetails(game.id, fallbackTitle, detailsData);
        return {
          uid: computeItemUid(canonicalUrl),
          sourcePlatform: 'Steam',
          title: detailsData?.name?.trim() || fallbackTitle,
          author: parsed.author,
          canonicalUrl,
          publishedAt: parsed.publishedAt,
          fetchedAt: now,
          evidenceLevel: parsed.evidenceLevel,
          rawText: parsed.description,
          mediaUrls: parsed.mediaUrls,
          tags: parsed.tags,
          isEvergreen: true,
        };
      }),
    );

    return enriched;
  }
}
