import {
  canonicalizeUrl,
  computeItemUid,
  fetchTextWithTimeout,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from './base';

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|quot|apos|amp);/g, (match, entity: string) => {
    switch (entity) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        if (entity.startsWith('#x')) {
          const code = Number.parseInt(entity.slice(2), 16);
          return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : '';
        }
        if (entity.startsWith('#')) {
          const code = Number.parseInt(entity.slice(1), 10);
          return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
            ? String.fromCodePoint(code)
            : '';
        }
        return match;
      }
    }
  });
}

function extractTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return decodeXmlEntities(match?.[1] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export class ArxivConnector implements BaseConnector {
  readonly id = 'arxiv';
  readonly supportedDomains = ['论文', 'ai', '科研', 'arxiv', '科技', '大模型'];
  readonly requiresApiKey = false;

  async explore(query: ExploreQuery, budget: number): Promise<ContentItem[]> {
    const limit = Math.max(1, Math.min(budget, 5));
    const kw =
      query.keywords.find((k) => /[a-zA-Z]/.test(k)) ??
      (query.isWildcard ? 'artificial intelligence' : '');
    if (!kw) return [];
    const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(kw)}&start=0&max_results=${limit}&sortBy=submittedDate&sortOrder=descending`;
    const { text } = await fetchTextWithTimeout(url, 10_000);
    const now = new Date().toISOString();

    const entries = text.match(/<entry>[\s\S]*?<\/entry>/gi) ?? [];
    const items: ContentItem[] = [];

    for (const entry of entries.slice(0, limit)) {
      const idUrl = extractTag(entry, 'id');
      const title = extractTag(entry, 'title');
      const summary = extractTag(entry, 'summary');
      const published = extractTag(entry, 'published');
      const author = extractTag(entry, 'name');
      if (!idUrl || !title) continue;

      let canonicalUrl: string;
      try {
        canonicalUrl = canonicalizeUrl(idUrl);
      } catch {
        continue;
      }

      items.push({
        uid: computeItemUid(canonicalUrl),
        sourcePlatform: 'arXiv',
        title,
        author: author || undefined,
        canonicalUrl,
        publishedAt: published || undefined,
        fetchedAt: now,
        evidenceLevel: summary.length >= 200 ? 'full_content' : 'snippet',
        rawText: summary || undefined,
        mediaUrls: [],
        tags: ['arXiv', 'Research'],
        isEvergreen: true,
      });
    }

    return items;
  }
}
