import {
  canonicalizeUrl,
  computeItemUid,
  fetchJsonWithTimeout,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from './base';

interface HnHit {
  objectID: string;
  title?: string;
  url?: string;
  author?: string;
  points?: number;
  num_comments?: number;
  created_at?: string;
  story_text?: string;
}

interface HnSearchResponse {
  hits: HnHit[];
}

export class HackerNewsConnector implements BaseConnector {
  readonly id = 'hackernews';
  readonly supportedDomains = ['科技', '开源', 'ai', '编程', '创意', '设计', '随缘'];
  readonly requiresApiKey = false;

  async explore(query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    const limit = Math.max(1, Math.min(budget, 8));
    const keyword = query.keywords.find((k) => /[a-zA-Z]/.test(k)) ?? '';
    if (!keyword && !query.isWildcard) {
      return [];
    }
    const url = keyword
      ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(keyword)}&tags=story&hitsPerPage=${limit}`
      : `https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=${limit}`;

    const data = await fetchJsonWithTimeout<HnSearchResponse>(url, 10_000);
    const now = new Date().toISOString();

    const items: ContentItem[] = [];
    for (const hit of data.hits ?? []) {
      if (!hit.title) continue;
      const targetUrl = hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`;
      let canonicalUrl: string;
      try {
        canonicalUrl = canonicalizeUrl(targetUrl);
      } catch {
        continue;
      }

      const rawText = hit.story_text
        ? hit.story_text
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        : `Hacker News story (${hit.points ?? 0} points, ${hit.num_comments ?? 0} comments).`;

      items.push({
        uid: computeItemUid(canonicalUrl),
        sourcePlatform: 'HN',
        title: hit.title.trim(),
        author: hit.author,
        canonicalUrl,
        publishedAt: hit.created_at,
        fetchedAt: now,
        evidenceLevel: hit.story_text && hit.story_text.length > 160 ? 'full_content' : 'snippet',
        rawText,
        mediaUrls: [],
        tags: ['HN', 'Tech'],
        isEvergreen: false,
      });
    }
    return items.slice(0, limit);
  }
}
