import type {
  MediaAsset,
  MediaSlotLayout,
  MediaTier,
  SpotIllustrationKind,
} from '@shared/edition';
import { isPublicHttpUrl } from '../connectors/base';

export type TargetImageSlot = 'auto' | 'landscape' | 'portrait' | 'square';

export interface ProbedImageInfo {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
  width: number;
  height: number;
}

export interface HostImageProcessInput {
  base64: string;
  mimeType: string;
  targetSlot: Exclude<TargetImageSlot, 'auto'>;
  maxWidth: number;
  quality: number;
}

export interface HostImageProcessResult {
  dataUri: string;
  width: number;
  height: number;
  byteLength: number;
}

export type ImageTransformFn = (
  input: HostImageProcessInput,
) => Promise<HostImageProcessResult | null>;

export interface ProcessedImageAsset extends MediaAsset {
  sourceUrl: string;
  slot: Exclude<MediaSlotLayout, 'none' | 'gallery_2'>;
  tier: MediaTier;
  inlined: boolean;
  byteLength: number;
  qualityScore: number;
}

export interface ProcessImageCandidateInput {
  url: string;
  caption?: string;
  alt?: string;
  source?: 'og' | 'article';
}

export interface ProcessImageOptions {
  targetSlot?: TargetImageSlot;
  maxImages?: number;
  maxWidth?: number;
  quality?: number;
  timeoutMs?: number;
  /** Optional Electron main-process nativeImage crop & compress bridge */
  transformImage?: ImageTransformFn;
  /** Optional custom fetch for unit tests */
  fetchFn?: typeof fetch;
}

const MAX_DOWNLOAD_BYTES = 6 * 1024 * 1024; // 6 MB raw download cap
const MAX_FALLBACK_INLINE_BYTES = 700 * 1024; // 700 KB pure-TS data-URI safety cap
const MIN_IMAGE_WIDTH = 320;
const MIN_IMAGE_HEIGHT = 180;
const EDITORIAL_MIN_WIDTH = 480;
const EDITORIAL_MIN_HEIGHT = 240;

export function classifyImageTier(width: number, height: number): MediaTier {
  return width >= EDITORIAL_MIN_WIDTH && height >= EDITORIAL_MIN_HEIGHT ? 'editorial' : 'thumbnail';
}

/**
 * Pure TypeScript binary header parser for PNG, JPEG, GIF, and WebP (VP8 / VP8L / VP8X).
 * Extracts exact pixel dimensions with zero native C++ dependencies.
 */
export function probeImageDimensions(buffer: Uint8Array): ProbedImageInfo | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width@16, height@20 (big-endian uint32)
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const width = view.getUint32(16, false);
    const height = view.getUint32(20, false);
    if (width > 0 && height > 0) {
      return { mimeType: 'image/png', width, height };
    }
    return null;
  }

  // GIF87a / GIF89a: width@6, height@8 (little-endian uint16)
  if (
    buffer.length >= 10 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38
  ) {
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    const width = view.getUint16(6, true);
    const height = view.getUint16(8, true);
    if (width > 0 && height > 0) {
      return { mimeType: 'image/gif', width, height };
    }
    return null;
  }

  // WebP: RIFF....WEBP
  if (
    buffer.length >= 30 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    const chunkTag = String.fromCharCode(buffer[12]!, buffer[13]!, buffer[14]!, buffer[15]!);
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);

    if (chunkTag === 'VP8X' && buffer.length >= 30) {
      const width = 1 + (buffer[24]! | (buffer[25]! << 8) | (buffer[26]! << 16));
      const height = 1 + (buffer[27]! | (buffer[28]! << 8) | (buffer[29]! << 16));
      if (width > 0 && height > 0) return { mimeType: 'image/webp', width, height };
    } else if (chunkTag === 'VP8 ' && buffer.length >= 30) {
      const width = view.getUint16(26, true) & 0x3fff;
      const height = view.getUint16(28, true) & 0x3fff;
      if (width > 0 && height > 0) return { mimeType: 'image/webp', width, height };
    } else if (chunkTag === 'VP8L' && buffer.length >= 25) {
      const bits = view.getUint32(21, true);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width > 0 && height > 0) return { mimeType: 'image/webp', width, height };
    }
    return null;
  }

  // JPEG: FF D8 ... SOF0..SOF15 markers
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    let offset = 2;
    while (offset + 4 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < buffer.length && buffer[offset] === 0xff) {
        offset += 1;
      }
      if (offset >= buffer.length) break;
      const marker = buffer[offset]!;
      offset += 1;

      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;

      if (offset + 2 > buffer.length) break;
      const segmentLength = view.getUint16(offset, false);
      if (segmentLength < 2 || offset + segmentLength > buffer.length) break;

      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);

      if (isSof && offset + 7 < buffer.length) {
        const height = view.getUint16(offset + 3, false);
        const width = view.getUint16(offset + 5, false);
        if (width > 0 && height > 0) {
          return { mimeType: 'image/jpeg', width, height };
        }
        return null;
      }
      offset += segmentLength;
    }
  }

  return null;
}

export function inferSlotFromDimensions(
  width: number,
  height: number,
): Exclude<MediaSlotLayout, 'none' | 'gallery_2'> {
  const ratio = width / Math.max(1, height);
  if (ratio >= 1.35) return 'landscape';
  if (ratio < 0.85) return 'portrait';
  return 'square';
}

export function scoreImageQuality(
  info: ProbedImageInfo,
  candidate: ProcessImageCandidateInput,
): { acceptable: boolean; score: number; tier: MediaTier; reason?: string } {
  const { width, height } = info;
  if (width < MIN_IMAGE_WIDTH || height < MIN_IMAGE_HEIGHT) {
    return {
      acceptable: false,
      score: 0,
      tier: 'thumbnail',
      reason: `too_small (${width}x${height})`,
    };
  }

  const ratio = width / height;
  if (ratio > 3.6 || ratio < 0.32) {
    return {
      acceptable: false,
      score: 0,
      tier: 'thumbnail',
      reason: `extreme_aspect_ratio (${ratio.toFixed(2)})`,
    };
  }

  const tier = classifyImageTier(width, height);
  let score = tier === 'editorial' ? 60 : 38;
  const megapixels = (width * height) / 1_000_000;
  if (width >= 900 && height >= 500) score += 22;
  else if (width >= 600 && height >= 360) score += 14;
  if (megapixels >= 0.35 && megapixels <= 8) score += 8;

  if (candidate.source === 'og') score += 6;
  if (candidate.caption || candidate.alt) score += 5;
  if (info.mimeType === 'image/gif') score -= 18; // avoid animated meme gifs unless only option

  return { acceptable: true, score: Math.max(0, Math.min(100, score)), tier };
}

async function downloadImageBytes(
  url: string,
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<Uint8Array | null> {
  if (!isPublicHttpUrl(url)) return null;
  const doFetch = async (withReferer: boolean): Promise<Response> => {
    const headers: Record<string, string> = {
      'User-Agent': withReferer
        ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        : 'PaperboyFrog/0.2 (+local-editorial-media)',
      Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.1',
    };
    if (withReferer) {
      try {
        headers.Referer = `${new URL(url).origin}/`;
      } catch {
        // ignore invalid origin
      }
    }
    return fetchFn(url, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  };

  try {
    let res = await doFetch(false);
    // Many Chinese game/anime CDNs return 403 without a browser User-Agent + same-origin Referer
    if (res.status === 403) {
      res = await doFetch(true);
    }
    if (!res.ok) return null;
    if (res.url && !isPublicHttpUrl(res.url)) return null;

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (contentType && !contentType.includes('image/') && !contentType.includes('octet-stream')) {
      return null;
    }

    const declaredLen = Number.parseInt(res.headers.get('content-length') ?? '', 10);
    if (Number.isFinite(declaredLen) && declaredLen > MAX_DOWNLOAD_BYTES) {
      return null;
    }

    const arrayBuf = await res.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_DOWNLOAD_BYTES) {
      return null;
    }
    return new Uint8Array(arrayBuf);
  } catch {
    return null;
  }
}

/**
 * Fetches candidate images, verifies real pixel dimensions & quality, optionally crops/compresses
 * via the Electron main-process nativeImage bridge, and returns print-ready MediaAssets.
 */
export async function processImageCandidates(
  candidates: readonly ProcessImageCandidateInput[],
  options: ProcessImageOptions = {},
): Promise<{ processed: ProcessedImageAsset[]; rejected: Array<{ url: string; reason: string }> }> {
  const maxImages = Math.max(1, Math.min(2, options.maxImages ?? 1));
  const targetSlot = options.targetSlot ?? 'auto';
  const maxWidth = options.maxWidth ?? 1160;
  const quality = options.quality ?? 84;
  const timeoutMs = options.timeoutMs ?? 8_000;
  const fetchFn = options.fetchFn ?? fetch;

  const uniqueCandidates: ProcessImageCandidateInput[] = [];
  const seen = new Set<string>();
  for (const cand of candidates) {
    const cleanUrl = cand.url.trim();
    if (!cleanUrl || seen.has(cleanUrl)) continue;
    seen.add(cleanUrl);
    uniqueCandidates.push({ ...cand, url: cleanUrl });
    if (uniqueCandidates.length >= 6) break;
  }

  const rejected: Array<{ url: string; reason: string }> = [];
  const inspected: Array<{
    candidate: ProcessImageCandidateInput;
    bytes: Uint8Array;
    info: ProbedImageInfo;
    score: number;
    tier: MediaTier;
  }> = [];

  await Promise.all(
    uniqueCandidates.map(async (candidate) => {
      const bytes = await downloadImageBytes(candidate.url, timeoutMs, fetchFn);
      if (!bytes) {
        rejected.push({ url: candidate.url, reason: 'fetch_failed_or_non_image' });
        return;
      }

      const info = probeImageDimensions(bytes);
      if (!info) {
        rejected.push({ url: candidate.url, reason: 'unsupported_or_corrupt_header' });
        return;
      }

      const verdict = scoreImageQuality(info, candidate);
      if (!verdict.acceptable) {
        rejected.push({ url: candidate.url, reason: verdict.reason ?? 'low_quality' });
        return;
      }

      inspected.push({ candidate, bytes, info, score: verdict.score, tier: verdict.tier });
    }),
  );

  inspected.sort((a, b) => b.score - a.score);
  const chosen = inspected.slice(0, maxImages);

  const processed: ProcessedImageAsset[] = [];

  for (const item of chosen) {
    const resolvedSlot: Exclude<MediaSlotLayout, 'none' | 'gallery_2'> =
      targetSlot === 'auto'
        ? inferSlotFromDimensions(item.info.width, item.info.height)
        : targetSlot;

    const caption =
      (item.candidate.caption ?? item.candidate.alt)?.trim().slice(0, 180) || undefined;
    const rawBase64 = Buffer.from(item.bytes).toString('base64');

    // Prefer main-process Electron nativeImage natural-aspect resize + extreme-ratio guard + JPEG compression
    if (options.transformImage) {
      try {
        const transformed = await options.transformImage({
          base64: rawBase64,
          mimeType: item.info.mimeType,
          targetSlot: resolvedSlot,
          maxWidth,
          quality,
        });
        if (transformed && transformed.dataUri.startsWith('data:image/')) {
          const finalTier = classifyImageTier(transformed.width, transformed.height);
          const finalSlot =
            finalTier === 'thumbnail' && resolvedSlot === 'landscape' ? 'square' : resolvedSlot;
          processed.push({
            url: transformed.dataUri,
            sourceUrl: item.candidate.url,
            width: transformed.width,
            height: transformed.height,
            caption,
            slot: finalSlot,
            tier: finalTier,
            inlined: true,
            byteLength: transformed.byteLength,
            qualityScore: item.score,
          });
          continue;
        }
      } catch {
        // Fall through cleanly to pure-TS inline or verified URL fallback
      }
    }

    // Pure-TS fallback: inline reasonably sized verified images as data URI for 100% offline PDF reliability
    const shouldInline = item.bytes.byteLength <= MAX_FALLBACK_INLINE_BYTES;
    const finalUrl = shouldInline
      ? `data:${item.info.mimeType};base64,${rawBase64}`
      : item.candidate.url;
    const finalSlot =
      item.tier === 'thumbnail' && resolvedSlot === 'landscape' ? 'square' : resolvedSlot;

    processed.push({
      url: finalUrl,
      sourceUrl: item.candidate.url,
      width: item.info.width,
      height: item.info.height,
      caption,
      slot: finalSlot,
      tier: item.tier,
      inlined: shouldInline,
      byteLength: item.bytes.byteLength,
      qualityScore: item.score,
    });
  }

  return { processed, rejected };
}

/**
 * Matches a topic/article against Paperboy Frog's built-in pixel spot illustrations.
 */
export function matchSpotIllustration(
  topics: readonly string[],
  hintText = '',
): { spotKind: SpotIllustrationKind; rationale: string } {
  const hay = `${topics.join(' ')} ${hintText}`.toLowerCase();
  if (/(游戏|steam|像素|indie|game|rpg|roguelike|switch|nintendo)/i.test(hay)) {
    return { spotKind: 'game', rationale: '命中游戏/像素娱乐视觉主题，匹配 game 像素插画' };
  }
  if (/(设计|创意|美术|插画|排版|摄影|艺术|手账|design|creative|art|typography)/i.test(hay)) {
    return { spotKind: 'creative', rationale: '命中设计与视觉创作主题，匹配 creative 像素插画' };
  }
  if (
    /(科技|开源|github|ai|大模型|agent|代码|编程|论文|rust|typescript|tech|software)/i.test(hay)
  ) {
    return { spotKind: 'tech', rationale: '命中科技/开源工程主题，匹配 tech 像素插画' };
  }
  if (/(随缘|寻宝|冷门|宝藏|精选|treasure|discover)/i.test(hay)) {
    return { spotKind: 'treasure', rationale: '命中寻宝/冷门探索主题，匹配 treasure 像素插画' };
  }
  return { spotKind: 'book', rationale: '命中通用深度阅读/文化主题，匹配 book 像素插画' };
}
