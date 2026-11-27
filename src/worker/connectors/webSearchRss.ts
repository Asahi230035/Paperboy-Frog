import Parser from 'rss-parser';
import {
  canonicalizeUrl,
  computeItemUid,
  fetchTextWithTimeout,
  isPublicHttpUrl,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from './base';
import { cleanRssSnippet } from './rss';

/**
 * Unwraps Bing News RSS redirect links (`https://www.bing.com/news/apiclick.aspx?...&url=...`)
 * so canonical URLs and Readability extraction hit the real publisher article directly.
 */
export function unwrapNewsRedirectUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname.includes('apiclick')) {
      const target = parsed.searchParams.get('url');
      if (target && isPublicHttpUrl(target)) {
        return target;
      }
    }
  } catch {
    // keep rawUrl for downstream canonicalization
  }
  return rawUrl;
}

/**
 * Free, zero-API-key multilingual open-web topic search via public Bing News & Google News RSS.
 * Ensures ANY user-specified Chinese or English topic (beyond tech/gaming/anime) returns genuinely
 * on-topic, up-to-date articles that Readability can then enrich into full editorial copy.
 */
export class OpenWebSearchConnector implements BaseConnector {
  readonly id = 'web_news_search';
  readonly supportedDomains = ['*'];
  readonly requiresApiKey = false;

  private readonly parser = new Parser();

  async explore(query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    const limit = Math.max(1, Math.min(budget, 12));
    const searchTerms = this.buildSearchQueries(query);
    if (searchTerms.length === 0) return [];

    const now = new Date().toISOString();
    const collected: ContentItem[] = [];
    const seenUrls = new Set<string>();

    for (const term of searchTerms) {
      if (collected.length >= limit) break;
      const isCjk = /[\u4e00-\u9fff]/.test(term);
      const endpoints = this.buildFeedEndpoints(term, isCjk, query.language);

      for (const feedUrl of endpoints) {
        if (collected.length >= limit) break;
        try {
          const { text } = await fetchTextWithTimeout(feedUrl, 9_000, {
            Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
          });
          const feed = await this.parser.parseString(text);

          for (const entry of feed.items ?? []) {
            if (collected.length >= limit) break;
            if (!entry.title || !entry.link) continue;

            const unwrapped = unwrapNewsRedirectUrl(entry.link);
            let canonicalUrl: string;
            try {
              canonicalUrl = canonicalizeUrl(unwrapped);
            } catch {
              continue;
            }
            if (!isPublicHttpUrl(canonicalUrl) || seenUrls.has(canonicalUrl)) {
              continue;
            }
            seenUrls.add(canonicalUrl);

            const cleanTitle = entry.title.replace(/\s+[-_|—]\s+[^-_|—]{2,32}$/, '').trim();
            const rawText = cleanRssSnippet(entry.contentSnippet ?? entry.content ?? '');
            const sourceName =
              extractTrailingSource(entry.title) ||
              entry.creator?.trim().slice(0, 24) ||
              inferFriendlySourceFromUrl(canonicalUrl);

            const safeMediaUrl =
              entry.enclosure?.url && isPublicHttpUrl(entry.enclosure.url)
                ? entry.enclosure.url
                : null;

            collected.push({
              uid: computeItemUid(canonicalUrl),
              sourcePlatform: sourceName,
              title: cleanTitle || entry.title.trim(),
              author: entry.creator?.trim() || undefined,
              canonicalUrl,
              publishedAt: entry.isoDate ?? entry.pubDate,
              fetchedAt: now,
              evidenceLevel:
                rawText.length >= 260
                  ? 'full_content'
                  : rawText.length >= 50
                    ? 'snippet'
                    : 'metadata_only',
              rawText: rawText || undefined,
              mediaUrls: safeMediaUrl ? [safeMediaUrl] : [],
              tags: Array.from(new Set([...query.topics.slice(0, 2), sourceName])).slice(0, 4),
              isEvergreen: query.issueType === 'magazine',
            });
          }
        } catch {
          // Gracefully try next endpoint
        }
      }
    }

    return collected;
  }

  private buildSearchQueries(query: ExploreQuery): string[] {
    const candidates: string[] = [];
    const pushQuery = (raw: string) => {
      const cleaned = compactSearchQuery(raw);
      if (
        cleaned &&
        !/(随缘|寻宝|探索|random|discover)/i.test(cleaned) &&
        !candidates.includes(cleaned)
      ) {
        candidates.push(cleaned);
      }
    };
    for (const kw of query.keywords) {
      pushQuery(kw);
    }
    for (const topic of query.topics) {
      pushQuery(topic);
    }
    if (candidates.length === 0 && query.isWildcard) {
      candidates.push(
        query.language === 'en' ? 'creative technology indie culture' : '科技 创意 独立文化',
      );
    }
    return candidates.slice(0, 3);
  }

  private buildFeedEndpoints(term: string, isCjk: boolean, language?: 'zh' | 'en'): string[] {
    const encoded = encodeURIComponent(term);
    const preferZh = isCjk || language === 'zh';
    const bingLang = preferZh ? 'zh-hans' : 'en-us';
    const googleParams = preferZh ? 'hl=zh-CN&gl=CN&ceid=CN:zh-Hans' : 'hl=en-US&gl=US&ceid=US:en';

    return [
      `https://www.bing.com/news/search?q=${encoded}&format=rss&setlang=${bingLang}`,
      `https://news.google.com/rss/search?q=${encoded}&${googleParams}`,
    ];
  }
}

function extractTrailingSource(rawTitle: string): string | null {
  const match = rawTitle.match(/\s+[-_|—]\s+([^-_|—]{2,28})$/);
  return match?.[1]?.trim() || null;
}

const KNOWN_SOURCE_LABELS: ReadonlyArray<[RegExp, string]> = [
  [/(?:^|\.)nga\.cn$|(?:^|\.)ngabbs\.com$/i, 'NGA 玩家社区'],
  [/(?:^|\.)bilibili\.com$/i, 'Bilibili'],
  [/(?:^|\.)miyoushe\.com$/i, '米游社'],
  [/(?:^|\.)kurobbs\.com$/i, '库街区'],
  [/(?:^|\.)taptap\.(?:cn|io)$/i, 'TapTap'],
  [/(?:^|\.)gamersky\.com$/i, '游民星空'],
  [/(?:^|\.)3dmgame\.com$/i, '3DM'],
  [/(?:^|\.)ali213\.net$/i, '游侠网'],
  [/(?:^|\.)zhihu\.com$/i, '知乎'],
  [/(?:^|\.)36kr\.com$/i, '36氪'],
  [/(?:^|\.)ithome\.com$/i, 'IT之家'],
  [/(?:^|\.)sspai\.com$/i, '少数派'],
  [/(?:^|\.)jiemian\.com$/i, '界面新闻'],
  [/(?:^|\.)gcores\.com$/i, '机核 GCORES'],
  [/(?:^|\.)yystv\.cn$/i, '游研社'],
  [/(?:^|\.)ign\.com$/i, 'IGN'],
  [/(?:^|\.)eurogamer\.net$/i, 'Eurogamer'],
  [/(?:^|\.)theverge\.com$/i, 'The Verge'],
  [/(?:^|\.)techcrunch\.com$/i, 'TechCrunch'],
];

export function inferFriendlySourceFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    for (const [pattern, label] of KNOWN_SOURCE_LABELS) {
      if (pattern.test(host)) return label;
    }
    return host.slice(0, 26) || 'Web News';
  } catch {
    return 'Web News';
  }
}

function compactSearchQuery(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // If user entered a long descriptive brief ("围绕《鸣潮》角色卡提希娅的一期主题读物：角色设定..."),
  // trim to the focused subject clause so Bing/Google News RSS returns relevant hits.
  const primary = trimmed.split(/[：:。！？\n]/)[0]?.trim() ?? trimmed;
  const cleaned = primary
    .replace(/^(?:围绕|关于|整理一期|帮我做一期|做一期)/, '')
    .replace(/(?:的一期主题读物|的主题读物|主题特刊|专题特刊|一期特刊)$/, '')
    .trim();
  const best = cleaned.length >= 2 ? cleaned : primary;
  return best.length > 36 ? best.slice(0, 36).trim() : best;
}
