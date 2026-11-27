import { ArxivConnector } from './arxiv';
import { BangumiConnector } from './bangumi';
import type { BaseConnector, ExploreQuery } from './base';
import { GitHubConnector } from './github';
import { HackerNewsConnector } from './hackernews';
import { RedditConnector } from './reddit';
import { RssConnector } from './rss';
import { SteamConnector } from './steam';
import { OpenWebSearchConnector } from './webSearchRss';

export class ConnectorRegistry {
  private readonly connectors = new Map<string, BaseConnector>();

  constructor(initial: BaseConnector[] = []) {
    for (const c of initial) {
      this.register(c);
    }
  }

  static createDefaultPublicRegistry(): ConnectorRegistry {
    return new ConnectorRegistry([
      new OpenWebSearchConnector(),
      new GitHubConnector(),
      new HackerNewsConnector(),
      new RssConnector(),
      new SteamConnector(),
      new BangumiConnector(),
      new ArxivConnector(),
      new RedditConnector(),
    ]);
  }

  register(connector: BaseConnector): void {
    this.connectors.set(connector.id, connector);
  }

  list(): BaseConnector[] {
    return Array.from(this.connectors.values());
  }

  count(): number {
    return this.connectors.size;
  }

  /**
   * Dynamically routes a topic query to the highest-relevance connectors while preventing
   * off-topic generalist feeds from drowning out focused or custom user topics.
   */
  selectForQuery(query: ExploreQuery, maxConnectors = 4): BaseConnector[] {
    const joined = [...query.topics, ...query.keywords].join(' ').toLowerCase();
    const isWildcardTopic =
      query.isWildcard === true ||
      /(随缘|寻宝|探索|random|discover)/.test(joined) ||
      joined.trim().length === 0;

    const scored = this.list().map((conn) => {
      if (conn.supportedDomains.includes('*')) {
        // Dedicated topic search connector gets top priority for custom/arbitrary topics
        return { conn, score: conn.id === 'web_news_search' ? 4 : 3 };
      }
      let score = 0;
      for (const domain of conn.supportedDomains) {
        if (domain === '随缘') {
          if (isWildcardTopic) score += 2;
          continue;
        }
        if (joined.includes(domain.toLowerCase())) {
          score += 3;
        }
      }
      return { conn, score };
    });

    const specializedMatches = scored.filter(
      (s) => !s.conn.supportedDomains.includes('*') && s.score >= 3,
    );
    const wildcardConnectors = scored.filter((s) => s.conn.supportedDomains.includes('*'));

    if (specializedMatches.length >= 2 && !isWildcardTopic) {
      const combined = [...specializedMatches, ...wildcardConnectors].sort(
        (a, b) => b.score - a.score,
      );
      return combined.slice(0, maxConnectors).map((s) => s.conn);
    }

    // For custom non-wildcard topics with no specialized domain match, prefer topic-aware search
    // connectors (web_news_search + english-capable search when latin keywords exist) instead of
    // unrelated generalist frontpage feeds.
    if (specializedMatches.length === 0 && !isWildcardTopic) {
      const hasLatinKeywords = query.keywords.some((k) => /[a-zA-Z]{2,}/.test(k));
      for (const entry of scored) {
        if (hasLatinKeywords && (entry.conn.id === 'reddit' || entry.conn.id === 'hackernews')) {
          entry.score += 2;
        }
      }
    } else if (isWildcardTopic) {
      for (const entry of scored) {
        if (entry.conn.id === 'hackernews' || entry.conn.id === 'rss') {
          entry.score += 1;
        }
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const chosen = scored
      .filter((s) => s.score > 0)
      .slice(0, maxConnectors)
      .map((s) => s.conn);
    return chosen.length > 0 ? chosen : this.list().slice(0, maxConnectors);
  }
}
