import type { SearchProvider } from '@shared/types';
import type { UnifiedLlmClient, WebSearchCandidate } from '../llm/client';
import {
  canonicalizeUrl,
  computeItemUid,
  probeUrlAlive,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from './base';
import { fetchAndExtractWebArticle } from './webExtractor';

export interface LlmWebSearchOptions {
  searchProvider: SearchProvider;
  searchApiKey: string | null;
  llmClient: UnifiedLlmClient | null;
}

/**
 * Engine 2: LLM native Search Grounding / optional Search APIs (Tavily, Brave, Serper)
 * with mandatory live HTTP verification + Readability extraction to eliminate hallucinated URLs.
 */
export class LlmWebSearchConnector implements BaseConnector {
  readonly id = 'llm_web_search';
  readonly supportedDomains = ['*'];
  readonly requiresApiKey = true;

  private readonly options: LlmWebSearchOptions;

  constructor(options: LlmWebSearchOptions) {
    this.options = options;
  }

  async explore(query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    if (this.options.searchProvider === 'none') return [];

    const limit = Math.max(1, Math.min(budget, 5));
    const searchQuery = [...query.topics, ...query.keywords].slice(0, 4).join(' ');
    if (!searchQuery.trim()) return [];

    let candidates: WebSearchCandidate[] = [];
    try {
      if (this.options.searchProvider === 'llm-native' && this.options.llmClient?.isConfigured()) {
        candidates = await this.options.llmClient.nativeWebSearch(searchQuery, limit);
      } else if (this.options.searchProvider === 'tavily' && this.options.searchApiKey) {
        candidates = await this.searchTavily(searchQuery, limit, this.options.searchApiKey);
      } else if (this.options.searchProvider === 'brave' && this.options.searchApiKey) {
        candidates = await this.searchBrave(searchQuery, limit, this.options.searchApiKey);
      } else if (this.options.searchProvider === 'serper' && this.options.searchApiKey) {
        candidates = await this.searchSerper(searchQuery, limit, this.options.searchApiKey);
      }
    } catch {
      return [];
    }

    const now = new Date().toISOString();
    const verified: ContentItem[] = [];

    for (const cand of candidates.slice(0, limit)) {
      let canonicalUrl: string;
      try {
        canonicalUrl = canonicalizeUrl(cand.url);
      } catch {
        continue;
      }

      // Mandatory live HTTP verification & Readability upgrade (anti-hallucination guard!)
      const extracted = await fetchAndExtractWebArticle(canonicalUrl, 8_000);
      if (extracted) {
        verified.push({
          uid: computeItemUid(extracted.canonicalUrl),
          sourcePlatform: 'Web Search',
          title: extracted.extracted.title || cand.title,
          author: extracted.extracted.author,
          canonicalUrl: extracted.canonicalUrl,
          fetchedAt: now,
          evidenceLevel: extracted.extracted.evidenceLevel,
          rawText: extracted.extracted.textContent || cand.snippet,
          mediaUrls: extracted.extracted.ogImage ? [extracted.extracted.ogImage] : [],
          tags: ['WebSearch', ...query.topics.slice(0, 2)],
          isEvergreen: query.issueType === 'magazine',
        });
        continue;
      }

      const alive = await probeUrlAlive(canonicalUrl, 5_000);
      if (!alive) continue;

      verified.push({
        uid: computeItemUid(canonicalUrl),
        sourcePlatform: 'Web Search',
        title: cand.title,
        canonicalUrl,
        fetchedAt: now,
        evidenceLevel: cand.snippet && cand.snippet.length >= 60 ? 'snippet' : 'metadata_only',
        rawText: cand.snippet,
        mediaUrls: [],
        tags: ['WebSearch', ...query.topics.slice(0, 2)],
        isEvergreen: query.issueType === 'magazine',
      });
    }

    return verified;
  }

  private async searchTavily(
    query: string,
    limit: number,
    apiKey: string,
  ): Promise<WebSearchCandidate[]> {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, query, max_results: limit }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{ title?: string; url?: string; content?: string }>;
    };
    return (data.results ?? [])
      .filter((r): r is { title: string; url: string; content?: string } =>
        Boolean(r.title && r.url),
      )
      .map((r) => ({ title: r.title, url: r.url, snippet: r.content }));
  }

  private async searchBrave(
    query: string,
    limit: number,
    apiKey: string,
  ): Promise<WebSearchCandidate[]> {
    const res = await fetch(
      `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${limit}`,
      {
        headers: { 'X-Subscription-Token': apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
    };
    return (data.web?.results ?? [])
      .filter((r): r is { title: string; url: string; description?: string } =>
        Boolean(r.title && r.url),
      )
      .map((r) => ({ title: r.title, url: r.url, snippet: r.description }));
  }

  private async searchSerper(
    query: string,
    limit: number,
    apiKey: string,
  ): Promise<WebSearchCandidate[]> {
    const res = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: { 'X-API-KEY': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: query, num: limit }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      organic?: Array<{ title?: string; link?: string; snippet?: string }>;
    };
    return (data.organic ?? [])
      .filter((r): r is { title: string; link: string; snippet?: string } =>
        Boolean(r.title && r.link),
      )
      .map((r) => ({ title: r.title, url: r.link, snippet: r.snippet }));
  }
}
