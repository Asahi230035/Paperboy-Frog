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

const TOPIC_RSS_FEEDS: Record<'indie_game' | 'anime' | 'design' | 'tech', string[]> = {
  indie_game: ['https://www.indiegamesplus.com/feed', 'https://www.rockpapershotgun.com/feed/news'],
  anime: ['https://www.animenewsnetwork.com/all/rss.xml?ann-edition=us'],
  design: ['https://www.thisiscolossal.com/feed/', 'https://www.itsnicethat.com/rss'],
  tech: ['https://lobste.rs/rss', 'https://hnrss.org/frontpage'],
};

/**
 * Selects domain-appropriate RSS feeds based on the user's requested topics so generalist
 * tech feeds (like hnrss) never pollute focused indie-game or anime editions.
 */
export function selectDefaultRssFeeds(query: ExploreQuery): string[] {
  if (query.rssFeeds && query.rssFeeds.length > 0) {
    return query.rssFeeds;
  }
  const joined = [...query.topics, ...query.keywords].join(' ').toLowerCase();
  const selected: string[] = [];

  if (/(独立游戏|游戏|steam|像素|indie|game)/.test(joined)) {
    selected.push(...TOPIC_RSS_FEEDS.indie_game);
  }
  if (/(动漫|番剧|新番|二次元|漫画|anime|manga|bangumi)/.test(joined)) {
    selected.push(...TOPIC_RSS_FEEDS.anime);
  }
  if (/(设计|创意|美术|插画|摄影|手账|design|creative|art)/.test(joined)) {
    selected.push(...TOPIC_RSS_FEEDS.design);
  }
  if (/(科技|开源|编程|ai|github|tech|open source|typescript)/.test(joined)) {
    selected.push(...TOPIC_RSS_FEEDS.tech);
  }

  if (selected.length === 0) {
    const isWildcard =
      query.isWildcard === true ||
      /(随缘|寻宝|探索|random|discover)/.test(joined) ||
      joined.trim().length === 0;
    if (!isWildcard) {
      return [];
    }
    // Generalist discovery ("随缘寻宝") mixes creative, indie game, and tech
    return [TOPIC_RSS_FEEDS.design[0]!, TOPIC_RSS_FEEDS.indie_game[0]!, TOPIC_RSS_FEEDS.tech[0]!];
  }

  return Array.from(new Set(selected)).slice(0, 3);
}

/**
 * Strips aggregator boilerplate (such as hnrss "Article URL: ... Comments URL: ... Points: 4 # Comments: 0")
 * so raw link-aggregator wrappers are never mistaken for readable article prose.
 */
export function cleanRssSnippet(raw: string): string {
  const plain = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();

  if (!plain) return '';

  // Reject hnrss / Lobsters metadata-only link wrappers so Readability fetches the real article
  if (/Article URL:\s*https?:\/\//i.test(plain) && /Comments URL:\s*https?:\/\//i.test(plain)) {
    return '';
  }
  if (/^Comments(\s*\|\s*https?:\/\/\S+)?$/i.test(plain)) {
    return '';
  }
  return plain.slice(0, 2000);
}

export class RssConnector implements BaseConnector {
  readonly id = 'rss';
  readonly supportedDomains = ['科技', '设计', '创意', '独立游戏', '动漫', '随缘', 'rss'];
  readonly requiresApiKey = false;

  private readonly parser = new Parser();

  async explore(query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    const limit = Math.max(1, Math.min(budget, 8));
    const feeds = selectDefaultRssFeeds(query);
    const now = new Date().toISOString();
    const collected: ContentItem[] = [];
    const perFeedCap = Math.max(2, Math.ceil(limit / Math.max(1, feeds.length)));

    for (const feedUrl of feeds) {
      if (collected.length >= limit) break;
      try {
        // Fetch via SSRF-safe, redirect-validated, size-bounded fetcher before XML parsing
        const { text } = await fetchTextWithTimeout(feedUrl, 9_000, {
          Accept:
            'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
        });
        const feed = await this.parser.parseString(text);
        let addedFromFeed = 0;
        for (const entry of feed.items ?? []) {
          if (collected.length >= limit || addedFromFeed >= perFeedCap) break;
          if (!entry.title || !entry.link) continue;
          let canonicalUrl: string;
          try {
            canonicalUrl = canonicalizeUrl(entry.link);
          } catch {
            continue;
          }
          const rawText = cleanRssSnippet(entry.contentSnippet ?? entry.content ?? '');
          const safeMediaUrl =
            entry.enclosure?.url && isPublicHttpUrl(entry.enclosure.url)
              ? entry.enclosure.url
              : null;

          collected.push({
            uid: computeItemUid(canonicalUrl),
            sourcePlatform: feed.title?.trim().slice(0, 24) || 'RSS',
            title: entry.title.trim(),
            author: entry.creator,
            canonicalUrl,
            publishedAt: entry.isoDate ?? entry.pubDate,
            fetchedAt: now,
            evidenceLevel:
              rawText.length >= 260
                ? 'full_content'
                : rawText.length >= 60
                  ? 'snippet'
                  : 'metadata_only',
            rawText: rawText || undefined,
            mediaUrls: safeMediaUrl ? [safeMediaUrl] : [],
            tags: ['RSS', ...(entry.categories?.slice(0, 2) ?? [])],
            isEvergreen: true,
          });
          addedFromFeed += 1;
        }
      } catch {
        // Resiliently skip unreachable or rejected feeds
      }
    }

    return collected;
  }
}
