import { createHash } from 'node:crypto';
import type { EvidenceLevel } from '@shared/edition';
import { isPublicHttpUrl } from '@shared/urlSafety';

export { isPublicHttpUrl };

export interface ContentItem {
  uid: string;
  sourcePlatform: string;
  title: string;
  author?: string;
  canonicalUrl: string;
  publishedAt?: string;
  fetchedAt: string;
  evidenceLevel: EvidenceLevel;
  rawText?: string;
  mediaUrls: string[];
  tags: string[];
  isEvergreen: boolean;
}

export interface ExploreQuery {
  topics: string[];
  keywords: string[];
  issueType: 'newspaper' | 'magazine' | 'auto';
  language?: 'zh' | 'en';
  isWildcard?: boolean;
  rssFeeds?: string[];
}

export interface BaseConnector {
  readonly id: string;
  readonly supportedDomains: string[];
  readonly requiresApiKey: boolean;
  explore(query: ExploreQuery, budget: number): Promise<ContentItem[]>;
}

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'ref',
  'spm',
  'from',
]);

/**
 * Normalizes a URL for deduplication: strips hash, tracking parameters, trailing slashes,
 * and lowercases protocol + hostname.
 */
export function canonicalizeUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl.trim());
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }

  parsed.hash = '';
  parsed.hostname = parsed.hostname.toLowerCase();
  if (
    (parsed.protocol === 'https:' && parsed.port === '443') ||
    (parsed.protocol === 'http:' && parsed.port === '80')
  ) {
    parsed.port = '';
  }

  for (const key of Array.from(parsed.searchParams.keys())) {
    if (TRACKING_PARAMS.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.searchParams.sort();

  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  }
  return parsed.toString();
}

export function computeItemUid(canonicalUrl: string): string {
  const digest = createHash('sha256').update(canonicalUrl).digest('hex').slice(0, 16);
  return `it_${digest}`;
}

export function computeClusterKey(title: string): string {
  const normalized = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok.length >= 2)
    .slice(0, 6)
    .sort()
    .join('_');
  return normalized || createHash('sha256').update(title).digest('hex').slice(0, 12);
}

export const USER_AGENT =
  'PaperboyFrog/0.1 (+https://github.com/paperboy-frog; local-first personal reader)';

const MAX_TEXT_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_JSON_RESPONSE_BYTES = 4 * 1024 * 1024;
const MAX_REDIRECT_HOPS = 5;

/**
 * Performs an HTTP fetch while manually validating every redirect hop against `isPublicHttpUrl`
 * so an external URL can never bounce requests into loopback, link-local, or private subnets.
 */
async function fetchWithPublicRedirects(
  initialUrl: string,
  init: Omit<RequestInit, 'redirect'>,
  maxRedirects = MAX_REDIRECT_HOPS,
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!isPublicHttpUrl(currentUrl)) {
      throw new Error(`Refusing to fetch non-public URL: ${currentUrl}`);
    }

    const res = await fetch(currentUrl, {
      ...init,
      redirect: 'manual',
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => undefined);
      if (!location) {
        throw new Error(`Redirect (${res.status}) missing Location header for ${currentUrl}`);
      }
      if (hop === maxRedirects) {
        throw new Error(`Too many redirects (>${maxRedirects}) fetching ${initialUrl}`);
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        throw new Error(`Invalid redirect target: ${location}`);
      }
      if (!isPublicHttpUrl(nextUrl)) {
        throw new Error(`Redirected to non-public URL: ${nextUrl}`);
      }
      currentUrl = nextUrl;
      continue;
    }

    const finalUrl = res.url || currentUrl;
    if (!isPublicHttpUrl(finalUrl)) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`Redirected to non-public URL: ${finalUrl}`);
    }
    return { response: res, finalUrl };
  }

  throw new Error(`Too many redirects fetching ${initialUrl}`);
}

function normalizeCharsetLabel(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^["']|["']$/g, '');
  if (!cleaned) return null;
  if (
    cleaned === 'gb2312' ||
    cleaned === 'gbk' ||
    cleaned === 'gb_2312' ||
    cleaned === 'gb_2312-80' ||
    cleaned === 'csgb2312' ||
    cleaned === 'x-gbk' ||
    cleaned === 'cp936' ||
    cleaned === 'ms936' ||
    cleaned === 'windows-936' ||
    cleaned === 'gb18030'
  ) {
    return 'gb18030';
  }
  if (cleaned === 'utf8' || cleaned === 'utf-8') {
    return 'utf-8';
  }
  try {
    new TextDecoder(cleaned);
    return cleaned;
  } catch {
    return null;
  }
}

function detectCharsetFromHeaderOrMarkup(bytes: Uint8Array, contentType: string): string | null {
  const headerMatch = contentType.match(/charset\s*=\s*["']?([^"';\s]+)/i);
  if (headerMatch?.[1]) {
    const normalized = normalizeCharsetLabel(headerMatch[1]);
    if (normalized) return normalized;
  }

  // Sniff the first 4 KB as ASCII/Latin-1 for XML encoding or HTML <meta charset> declarations
  const headSlice = bytes.subarray(0, Math.min(bytes.byteLength, 4096));
  const headAscii = new TextDecoder('latin1').decode(headSlice);

  const patterns = [
    /<\?xml[^>]+encoding\s*=\s*["']([^"']+)["']/i,
    /<meta[^>]+charset\s*=\s*["']?\s*([^"';\s/>]+)/i,
    /<meta[^>]+content\s*=\s*["'][^"']*charset\s*=\s*([^"';\s]+)[^"']*["'][^>]*http-equiv\s*=\s*["']?content-type/i,
  ];
  for (const pat of patterns) {
    const m = headAscii.match(pat);
    if (m?.[1]) {
      const normalized = normalizeCharsetLabel(m[1]);
      if (normalized) return normalized;
    }
  }
  return null;
}

function countReplacementChars(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 0xfffd) count += 1;
  }
  return count;
}

/**
 * Decodes HTTP response bytes using the declared charset (HTTP header or HTML/XML meta),
 * supporting GB2312/GBK/GB18030, Big5, Shift_JIS, etc., with a GB18030 mojibake fallback
 * for legacy Chinese sites that omit or misreport their charset.
 */
export function decodeResponseBytes(bytes: Uint8Array, contentType = ''): string {
  if (bytes.byteLength === 0) return '';

  // Respect UTF-16 BOM if present
  if (bytes.byteLength >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(bytes);
    }
    if (bytes[0] === 0xfe && bytes[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(bytes);
    }
  }

  const detected = detectCharsetFromHeaderOrMarkup(bytes, contentType);
  const primaryEncoding = detected ?? 'utf-8';
  let decoded: string;
  try {
    decoded = new TextDecoder(primaryEncoding).decode(bytes);
  } catch {
    decoded = new TextDecoder('utf-8').decode(bytes);
  }

  // Fallback for legacy GBK/GB2312 pages that omit or lie about UTF-8 encoding
  if (primaryEncoding === 'utf-8') {
    const badUtf8 = countReplacementChars(decoded);
    const nonSpaceLen = Math.max(1, decoded.replace(/\s+/g, '').length);
    if (badUtf8 >= 6 && badUtf8 / nonSpaceLen >= 0.015) {
      try {
        const gbDecoded = new TextDecoder('gb18030').decode(bytes);
        const badGb = countReplacementChars(gbDecoded);
        if (badGb < badUtf8 * 0.25) {
          return gbDecoded;
        }
      } catch {
        // Ignore if runtime lacks gb18030 decoder
      }
    }
  }

  return decoded;
}

async function readResponseTextBounded(res: Response, maxBytes: number): Promise<string> {
  const contentLength = Number(res.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`Response exceeds maximum allowed size (${maxBytes} bytes)`);
  }

  const contentType = res.headers.get('content-type') ?? '';

  if (res.body) {
    const reader = res.body.getReader();
    let totalBytes = 0;
    const chunks: Uint8Array[] = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const remaining = maxBytes - totalBytes;
        if (value.byteLength >= remaining) {
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining));
            totalBytes += remaining;
          }
          await reader.cancel().catch(() => undefined);
          break;
        }
        chunks.push(value);
        totalBytes += value.byteLength;
      }
    } finally {
      reader.releaseLock();
    }
    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return decodeResponseBytes(combined, contentType);
  }

  const rawBuffer = new Uint8Array(await res.arrayBuffer());
  return decodeResponseBytes(rawBuffer.subarray(0, maxBytes), contentType);
}

export async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs = 10_000,
  headers: Record<string, string> = {},
): Promise<T> {
  const { response: res } = await fetchWithPublicRedirects(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      ...headers,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const rawText = await readResponseTextBounded(res, MAX_JSON_RESPONSE_BYTES);
  return JSON.parse(rawText) as T;
}

export async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 10_000,
  headers: Record<string, string> = {},
  maxBytes = MAX_TEXT_RESPONSE_BYTES,
): Promise<{ text: string; contentType: string; finalUrl: string }> {
  const { response: res, finalUrl } = await fetchWithPublicRedirects(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      ...headers,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }

  const text = await readResponseTextBounded(res, maxBytes);
  return {
    text,
    contentType: res.headers.get('content-type') ?? '',
    finalUrl,
  };
}

export async function probeUrlAlive(url: string, timeoutMs = 6_000): Promise<boolean> {
  if (!isPublicHttpUrl(url)) return false;
  try {
    const { response: res } = await fetchWithPublicRedirects(url, {
      method: 'HEAD',
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel().catch(() => undefined);
    if (res.ok) return true;
    if (res.status === 405 || res.status === 403) {
      const { response: getRes } = await fetchWithPublicRedirects(url, {
        method: 'GET',
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(timeoutMs),
      });
      const ok = getRes.ok;
      await getRes.body?.cancel().catch(() => undefined);
      return ok;
    }
    return false;
  } catch {
    return false;
  }
}
