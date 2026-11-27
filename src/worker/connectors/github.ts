import {
  canonicalizeUrl,
  computeItemUid,
  fetchJsonWithTimeout,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from './base';

interface GitHubRepoItem {
  full_name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  language: string | null;
  topics?: string[];
  updated_at: string;
  owner?: { login: string };
}

interface GitHubSearchResponse {
  items: GitHubRepoItem[];
}

export class GitHubConnector implements BaseConnector {
  readonly id = 'github';
  readonly supportedDomains = ['科技', '开源', 'tech', 'ai', '编程', 'github', '随缘'];
  readonly requiresApiKey = false;

  async explore(query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    const limit = Math.max(1, Math.min(budget, 8));
    const terms = query.keywords.filter((k) => /[a-zA-Z0-9]/.test(k)).slice(0, 3);
    if (terms.length === 0 && !query.isWildcard) {
      return [];
    }
    const searchTerms = terms.length > 0 ? terms.join(' ') : 'stars:>500';
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const q = `${searchTerms} pushed:>${since}`;
    const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=${limit}`;

    const data = await fetchJsonWithTimeout<GitHubSearchResponse>(url, 10_000, {
      Accept: 'application/vnd.github+json',
    });

    const now = new Date().toISOString();
    return (data.items ?? []).slice(0, limit).map((repo) => {
      const canonicalUrl = canonicalizeUrl(repo.html_url);
      const description = repo.description?.trim() ?? '';
      const rawText = [
        description,
        `GitHub repository ${repo.full_name} (${repo.stargazers_count} stars${repo.language ? `, ${repo.language}` : ''}).`,
      ]
        .filter(Boolean)
        .join(' ');

      return {
        uid: computeItemUid(canonicalUrl),
        sourcePlatform: 'GitHub',
        title: `${repo.full_name}${description ? ` — ${description.slice(0, 64)}` : ''}`,
        author: repo.owner?.login,
        canonicalUrl,
        publishedAt: repo.updated_at,
        fetchedAt: now,
        evidenceLevel: description.length >= 40 ? 'snippet' : 'metadata_only',
        rawText,
        mediaUrls: [],
        tags: [
          'GitHub',
          ...(repo.language ? [repo.language] : []),
          ...(repo.topics ?? []).slice(0, 2),
        ],
        isEvergreen: true,
      };
    });
  }
}
