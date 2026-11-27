import {
  canonicalizeUrl,
  computeItemUid,
  fetchJsonWithTimeout,
  isPublicHttpUrl,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from './base';

interface BangumiCalendarEntry {
  weekday: { cn: string };
  items: Array<{
    id: number;
    name: string;
    name_cn?: string;
    summary?: string;
    air_date?: string;
    rating?: { score?: number };
    images?: { large?: string; common?: string };
  }>;
}

interface BangumiSubjectDetail {
  id: number;
  name?: string;
  name_cn?: string;
  summary?: string;
  date?: string;
  eps?: number;
  total_episodes?: number;
  rating?: { score?: number; total?: number };
  images?: { large?: string; common?: string; medium?: string };
  tags?: Array<{ name: string; count?: number }>;
  infobox?: Array<{ key: string; value: string | Array<{ v?: string }> }>;
}

const INFOBOX_DUMP_PATTERN =
  /(中文名\s*[:：]|话数\s*[:：]|放送开始\s*[:：]|放送星期\s*[:：]|官方网站\s*[:：])/;

export function sanitizeBangumiSummary(raw: string | undefined): string {
  if (!raw) return '';
  const cleaned = raw
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!cleaned) return '';

  // Reject raw scraped Bangumi sidebar infobox strings ("中文名: ... 话数: * 放送开始: ...")
  const infoboxHits = (
    cleaned.match(
      /(中文名|话数|放送开始|放送星期|原作|导演|脚本|人物设定|音乐|动画制作)\s*[:：]/g,
    ) ?? []
  ).length;
  if (infoboxHits >= 2 || (INFOBOX_DUMP_PATTERN.test(cleaned) && cleaned.length < 260)) {
    return '';
  }
  return cleaned;
}

function extractInfoboxStudio(infobox?: BangumiSubjectDetail['infobox']): string | undefined {
  if (!infobox) return undefined;
  const entry = infobox.find((item) => /^(动画制作|制作|原作)$/.test(item.key.trim()));
  if (!entry) return undefined;
  if (typeof entry.value === 'string') return entry.value.trim() || undefined;
  if (Array.isArray(entry.value)) {
    const joined = entry.value
      .map((v) => v.v?.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(' / ');
    return joined || undefined;
  }
  return undefined;
}

export function buildBangumiItem(
  anime: BangumiCalendarEntry['items'][number],
  detail: BangumiSubjectDetail | undefined,
  now: string,
): ContentItem {
  const canonicalUrl = canonicalizeUrl(`https://bgm.tv/subject/${anime.id}`);
  const displayTitle =
    detail?.name_cn?.trim() || anime.name_cn?.trim() || detail?.name?.trim() || anime.name.trim();
  const cleanSummary =
    sanitizeBangumiSummary(detail?.summary) || sanitizeBangumiSummary(anime.summary);
  const score = detail?.rating?.score ?? anime.rating?.score;
  const scoreVotes = detail?.rating?.total;
  const airDate = detail?.date || anime.air_date;
  const eps = detail?.total_episodes || detail?.eps;
  const studio = extractInfoboxStudio(detail?.infobox);
  const rawPoster =
    detail?.images?.large || detail?.images?.common || anime.images?.large || anime.images?.common;
  const poster = rawPoster && isPublicHttpUrl(rawPoster) ? rawPoster : undefined;

  const metaBits: string[] = [];
  if (airDate) metaBits.push(`开播：${airDate}`);
  if (typeof eps === 'number' && eps > 0) metaBits.push(`共 ${eps} 话`);
  if (studio) metaBits.push(`制作：${studio}`);
  if (typeof score === 'number' && score > 0) {
    metaBits.push(
      scoreVotes && scoreVotes > 0
        ? `Bangumi 评分 ${score.toFixed(1)}（${scoreVotes} 人评分）`
        : `Bangumi 评分 ${score.toFixed(1)}`,
    );
  }

  const rawTextParts: string[] = [];
  if (cleanSummary) {
    rawTextParts.push(cleanSummary.slice(0, 900));
  }
  if (metaBits.length > 0) {
    rawTextParts.push(`${metaBits.join(' · ')}。`);
  }

  const rawText =
    rawTextParts.join('\n\n').trim() ||
    `Bangumi 当季番剧《${displayTitle}》${score ? `（评分 ${score.toFixed(1)}）` : ''}。`;

  const topTags = (detail?.tags ?? [])
    .map((t) => t.name.trim())
    .filter((name) => name.length >= 2 && name.length <= 10 && !/^\d{4}/.test(name))
    .slice(0, 2);

  const evidenceLevel: ContentItem['evidenceLevel'] =
    cleanSummary.length >= 100
      ? 'full_content'
      : cleanSummary.length >= 40
        ? 'snippet'
        : 'metadata_only';

  return {
    uid: computeItemUid(canonicalUrl),
    sourcePlatform: 'Bangumi',
    title: displayTitle,
    author: studio,
    canonicalUrl,
    publishedAt: airDate,
    fetchedAt: now,
    evidenceLevel,
    rawText,
    mediaUrls: poster ? [poster] : [],
    tags: Array.from(new Set(['Bangumi', '新番', ...topTags])).slice(0, 4),
    isEvergreen: true,
  };
}

export class BangumiConnector implements BaseConnector {
  readonly id = 'bangumi';
  readonly supportedDomains = ['动漫', '番剧', '新番', '二次元', 'anime', 'bangumi'];
  readonly requiresApiKey = false;

  async explore(_query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    const limit = Math.max(1, Math.min(budget, 6));
    const data = await fetchJsonWithTimeout<BangumiCalendarEntry[]>(
      'https://api.bgm.tv/calendar',
      10_000,
    );
    const now = new Date().toISOString();
    const flattened = (data ?? []).flatMap((day) => day.items ?? []);

    flattened.sort((a, b) => (b.rating?.score ?? 0) - (a.rating?.score ?? 0));
    const top = flattened.slice(0, limit);

    // Concurrently enrich each subject with Bangumi v0 detail API for real synopsis, studio, tags & poster
    const enriched = await Promise.all(
      top.map(async (anime) => {
        let detail: BangumiSubjectDetail | undefined;
        try {
          detail = await fetchJsonWithTimeout<BangumiSubjectDetail>(
            `https://api.bgm.tv/v0/subjects/${anime.id}`,
            6_500,
          );
        } catch {
          // Fall back gracefully to calendar metadata
        }
        return buildBangumiItem(anime, detail, now);
      }),
    );

    return enriched;
  }
}
