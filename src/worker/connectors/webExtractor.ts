import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import type { EvidenceLevel } from '@shared/edition';
import { canonicalizeUrl, fetchTextWithTimeout, isPublicHttpUrl } from './base';

export interface ExtractedImageCandidate {
  url: string;
  alt?: string;
  caption?: string;
  source: 'og' | 'article';
  hintWidth?: number;
  hintHeight?: number;
}

export interface ExtractedWebArticle {
  title?: string;
  author?: string;
  textContent: string;
  excerpt?: string;
  ogImage?: string;
  candidateImages: ExtractedImageCandidate[];
  evidenceLevel: EvidenceLevel;
}

const JUNK_IMAGE_URL_PATTERNS = [
  /\.ico(?:$|\?)/i,
  /\.svg(?:$|\?)/i,
  /favicon/i,
  /apple-touch-icon/i,
  /\/sprite/i,
  /gravatar\.com\/avatar/i,
  /\/emoji\//i,
  /twemoji/i,
  /pixel\.gif/i,
  /1x1\./i,
  /doubleclick\.net/i,
  /google-analytics\.com/i,
  /googlesyndication/i,
  /shields\.io/i,
  /badgen\.net/i,
  /\/badges?\//i,
  /\/ads?\//i,
  /tracking/i,
  /spacer\./i,
];

function isLikelyEditorialImageUrl(resolvedUrl: string): boolean {
  if (!isPublicHttpUrl(resolvedUrl)) return false;
  if (resolvedUrl.length > 1024) return false;
  return !JUNK_IMAGE_URL_PATTERNS.some((pattern) => pattern.test(resolvedUrl));
}

function resolveCandidateImageUrl(raw: string | null | undefined, pageUrl: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return null;
  try {
    const resolved = new URL(trimmed, pageUrl).toString();
    return isLikelyEditorialImageUrl(resolved) ? resolved : null;
  } catch {
    return null;
  }
}

function pickBestFromSrcset(srcset: string | null | undefined): string | null {
  if (!srcset) return null;
  const entries = srcset
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [url, descriptor] = part.split(/\s+/);
      let weight = 1;
      if (descriptor?.endsWith('w')) {
        const w = Number.parseInt(descriptor.slice(0, -1), 10);
        if (Number.isFinite(w) && w > 0) weight = w;
      } else if (descriptor?.endsWith('x')) {
        const x = Number.parseFloat(descriptor.slice(0, -1));
        if (Number.isFinite(x) && x > 0) weight = x * 600;
      }
      return { url: url ?? '', weight };
    })
    .filter((e) => Boolean(e.url));

  if (entries.length === 0) return null;
  entries.sort((a, b) => b.weight - a.weight);
  return entries[0]?.url ?? null;
}

function parseOptionalDim(raw: string | null | undefined): number | undefined {
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Computes language-balanced text richness units (CJK glyphs carry ~1.8x Latin information density)
 * so Chinese and English articles are classified consistently as full_content / snippet / metadata_only.
 */
export function computeContentRichnessUnits(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const cjk = (trimmed.match(/[\u3000-\u9fff\uff00-\uffef]/g) ?? []).length;
  return Math.round(cjk * 1.8 + (trimmed.length - cjk));
}

export function classifyEvidenceLevel(text: string): EvidenceLevel {
  const units = computeContentRichnessUnits(text);
  if (units >= 420) return 'full_content';
  if (units >= 100) return 'snippet';
  return 'metadata_only';
}

/**
 * Pure HTML -> Readability article + multi-image candidate extractor using linkedom.
 */
export function extractWebArticleFromHtml(html: string, pageUrl: string): ExtractedWebArticle {
  const { document } = parseHTML(html);

  const seenUrls = new Set<string>();
  const candidateImages: ExtractedImageCandidate[] = [];

  const pushCandidate = (candidate: ExtractedImageCandidate) => {
    if (seenUrls.has(candidate.url)) return;
    if (candidateImages.length >= 12) return;
    seenUrls.add(candidate.url);
    candidateImages.push(candidate);
  };

  // 1. Collect meta OG / Twitter hero images first
  const metaSelectors = [
    'meta[property="og:image"]',
    'meta[property="og:image:secure_url"]',
    'meta[name="twitter:image"]',
    'meta[name="twitter:image:src"]',
  ];
  let resolvedOgImage: string | undefined;
  for (const selector of metaSelectors) {
    const raw = document.querySelector(selector)?.getAttribute('content');
    const resolved = resolveCandidateImageUrl(raw, pageUrl);
    if (resolved) {
      if (!resolvedOgImage) resolvedOgImage = resolved;
      pushCandidate({ url: resolved, source: 'og' });
    }
  }

  // 2. Collect inline images from main/article/body BEFORE Readability mutates DOM
  const articleScope =
    document.querySelector('article') ??
    document.querySelector('main') ??
    document.querySelector('[role="main"]') ??
    document.body;

  if (articleScope) {
    const imgEls = Array.from(articleScope.querySelectorAll('img'));
    for (const img of imgEls) {
      const hintWidth = parseOptionalDim(img.getAttribute('width'));
      const hintHeight = parseOptionalDim(img.getAttribute('height'));
      // Skip explicit tiny icons/avatars declared in HTML attributes
      if ((hintWidth && hintWidth < 160) || (hintHeight && hintHeight < 110)) {
        continue;
      }

      const rawSrc =
        pickBestFromSrcset(img.getAttribute('srcset')) ??
        pickBestFromSrcset(img.getAttribute('data-srcset')) ??
        img.getAttribute('data-original') ??
        img.getAttribute('data-src') ??
        img.getAttribute('data-lazy-src') ??
        img.getAttribute('src');

      const resolved = resolveCandidateImageUrl(rawSrc, pageUrl);
      if (!resolved) continue;

      const alt = img.getAttribute('alt')?.trim() || undefined;
      const figure = img.closest('figure');
      const caption = figure?.querySelector('figcaption')?.textContent?.trim() || undefined;

      pushCandidate({
        url: resolved,
        alt: alt?.slice(0, 160),
        caption: caption?.slice(0, 200),
        source: 'article',
        hintWidth,
        hintHeight,
      });
    }
  }

  const reader = new Readability(document as unknown as Document);
  const parsed = reader.parse();
  let cleanText = (parsed?.textContent ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 8000);

  // Strip raw cgit / gitweb commit header dumps or severely corrupted mojibake text
  if (isRawGitOrCodeHeaderNoise(cleanText) || isMojibakeText(cleanText)) {
    cleanText = '';
  }

  const rawExcerpt = parsed?.excerpt?.trim();
  const safeExcerpt = rawExcerpt && !isMojibakeText(rawExcerpt) ? rawExcerpt : undefined;

  const evidenceLevel: EvidenceLevel = classifyEvidenceLevel(cleanText);

  return {
    title: parsed?.title?.trim() || undefined,
    author: parsed?.byline?.trim() || undefined,
    textContent: cleanText,
    excerpt: safeExcerpt,
    ogImage: resolvedOgImage ?? candidateImages[0]?.url,
    candidateImages,
    evidenceLevel,
  };
}

/**
 * Detects severely corrupted text dominated by Unicode replacement characters (U+FFFD),
 * preventing undecodable legacy-charset pages from leaking into curated PDF copy.
 */
export function isMojibakeText(text: string): boolean {
  if (!text) return false;
  let replacementCount = 0;
  let nonSpaceCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0xfffd) {
      replacementCount += 1;
      nonSpaceCount += 1;
    } else if (code > 0x20) {
      nonSpaceCount += 1;
    }
  }
  if (replacementCount === 0 || nonSpaceCount === 0) return false;
  return (
    replacementCount >= 18 || (replacementCount >= 6 && replacementCount / nonSpaceCount >= 0.03)
  );
}

export function isRawGitOrCodeHeaderNoise(text: string): boolean {
  const sample = text.slice(0, 600);
  if (!sample) return false;
  const gitHeaderSignals = [
    /\bdiff\s+options\b/i,
    /\bcommitter\b/i,
    /\bcommit[0-9a-f]{20,40}\b/i,
    /\btree[0-9a-f]{20,40}\b/i,
    /\bparent[0-9a-f]{20,40}\b/i,
    /downloadlinux-[0-9a-f]{12,}/i,
  ];
  let gitHits = 0;
  for (const pat of gitHeaderSignals) {
    if (pat.test(sample)) gitHits += 1;
  }
  if (gitHits >= 2 && text.length < 700) return true;

  // Also reject obvious bot/JS/login walls masquerading as article text
  const wallPatterns = [
    /please enable javascript/i,
    /verify you are human/i,
    /just a moment\.\.\./i,
    /access denied|403 forbidden/i,
    /sign in to continue reading/i,
  ];
  if (text.length < 320 && wallPatterns.some((pat) => pat.test(sample))) {
    return true;
  }
  return false;
}

export async function fetchAndExtractWebArticle(
  rawUrl: string,
  timeoutMs = 9_000,
): Promise<{ canonicalUrl: string; extracted: ExtractedWebArticle } | null> {
  try {
    const { text, contentType, finalUrl } = await fetchTextWithTimeout(rawUrl, timeoutMs);
    const canonicalUrl = canonicalizeUrl(finalUrl);
    if (!contentType.toLowerCase().includes('html') && !text.includes('<html')) {
      return null;
    }
    const extracted = extractWebArticleFromHtml(text, canonicalUrl);
    return { canonicalUrl, extracted };
  } catch {
    return null;
  }
}
