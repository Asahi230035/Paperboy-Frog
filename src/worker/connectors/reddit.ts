import {
  canonicalizeUrl,
  computeItemUid,
  fetchJsonWithTimeout,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from './base';

interface RedditListing {
  data?: {
    children?: Array<{
      data?: {
        id: string;
        title?: string;
        author?: string;
        permalink?: string;
        url?: string;
        selftext?: string;
        subreddit?: string;
        created_utc?: number;
      };
    }>;
  };
}

export class RedditConnector implements BaseConnector {
  readonly id = 'reddit';
  readonly supportedDomains = ['社区', '独立游戏', '设计', '科技', '创意', '随缘'];
  readonly requiresApiKey = false;

  async explore(query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    const limit = Math.max(1, Math.min(budget, 6));
    const kw =
      query.keywords.find((k) => /[a-zA-Z0-9]/.test(k)) ?? (query.isWildcard ? 'indiegames' : '');
    if (!kw) return [];
    const url = `https://www.reddit.com/search.json?q=${encodeURIComponent(kw)}&sort=hot&limit=${limit}`;
    const listing = await fetchJsonWithTimeout<RedditListing>(url, 9_000);
    const now = new Date().toISOString();

    const items: ContentItem[] = [];
    for (const child of listing.data?.children ?? []) {
      const post = child.data;
      if (!post?.title) continue;
      const targetUrl = post.permalink ? `https://www.reddit.com${post.permalink}` : post.url;
      if (!targetUrl) continue;

      let canonicalUrl: string;
      try {
        canonicalUrl = canonicalizeUrl(targetUrl);
      } catch {
        continue;
      }

      const body = post.selftext?.trim() ?? '';
      items.push({
        uid: computeItemUid(canonicalUrl),
        sourcePlatform: post.subreddit ? `r/${post.subreddit}` : 'Reddit',
        title: post.title.trim(),
        author: post.author,
        canonicalUrl,
        publishedAt: post.created_utc ? new Date(post.created_utc * 1000).toISOString() : undefined,
        fetchedAt: now,
        evidenceLevel:
          body.length >= 260 ? 'full_content' : body.length >= 60 ? 'snippet' : 'metadata_only',
        rawText: body.slice(0, 2000) || undefined,
        mediaUrls: [],
        tags: ['Reddit', ...(post.subreddit ? [post.subreddit] : [])],
        isEvergreen: false,
      });
    }

    return items.slice(0, limit);
  }
}
