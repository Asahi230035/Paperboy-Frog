import { describe, expect, it } from 'vitest';
import {
  extractWebArticleFromHtml,
  isRawGitOrCodeHeaderNoise,
} from '../src/worker/connectors/webExtractor';
import {
  inferSlotFromDimensions,
  matchSpotIllustration,
  probeImageDimensions,
  processImageCandidates,
} from '../src/worker/media/imageProcessor';

/** Builds a minimal valid PNG binary header with arbitrary width x height */
function makePngBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(32);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  buf.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8);
  const view = new DataView(buf.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

/** Builds a minimal valid JPEG binary header containing an SOF0 marker */
function makeJpegBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(20);
  const view = new DataView(buf.buffer);
  buf[0] = 0xff;
  buf[1] = 0xd8; // SOI
  buf[2] = 0xff;
  buf[3] = 0xc0; // SOF0
  view.setUint16(4, 11, false); // length
  buf[6] = 8; // precision
  view.setUint16(7, height, false);
  view.setUint16(9, width, false);
  buf[18] = 0xff;
  buf[19] = 0xd9; // EOI
  return buf;
}

/** Builds a minimal valid GIF89a header */
function makeGifBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(14);
  buf.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  const view = new DataView(buf.buffer);
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);
  return buf;
}

/** Builds a minimal valid WebP VP8X header */
function makeWebpVp8xBytes(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(32);
  buf.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  buf.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  buf.set([0x56, 0x50, 0x38, 0x58], 12); // VP8X
  const wMinus1 = width - 1;
  const hMinus1 = height - 1;
  buf[24] = wMinus1 & 0xff;
  buf[25] = (wMinus1 >> 8) & 0xff;
  buf[26] = (wMinus1 >> 16) & 0xff;
  buf[27] = hMinus1 & 0xff;
  buf[28] = (hMinus1 >> 8) & 0xff;
  buf[29] = (hMinus1 >> 16) & 0xff;
  return buf;
}

describe('Image Processor & Multi-Image Extraction Pipeline', () => {
  it('probes exact dimensions from PNG, JPEG, GIF, and WebP binary headers', () => {
    expect(probeImageDimensions(makePngBytes(1280, 720))).toEqual({
      mimeType: 'image/png',
      width: 1280,
      height: 720,
    });
    expect(probeImageDimensions(makeJpegBytes(900, 1200))).toEqual({
      mimeType: 'image/jpeg',
      width: 900,
      height: 1200,
    });
    expect(probeImageDimensions(makeGifBytes(640, 640))).toEqual({
      mimeType: 'image/gif',
      width: 640,
      height: 640,
    });
    expect(probeImageDimensions(makeWebpVp8xBytes(1600, 900))).toEqual({
      mimeType: 'image/webp',
      width: 1600,
      height: 900,
    });
  });

  it('extracts OG + inline article images while filtering icons, svgs, and tiny pixels', () => {
    const html = `<!DOCTYPE html>
      <html>
        <head>
          <meta property="og:image" content="https://cdn.example.org/hero-cover.jpg" />
          <title>Indie Pixel Art Essay</title>
        </head>
        <body>
          <article>
            <h1>Indie Pixel Art Essay</h1>
            <p>${'Detailed editorial story about pixel art palettes and printing craft. '.repeat(12)}</p>
            <img src="https://cdn.example.org/favicon.ico" />
            <img src="https://cdn.example.org/icon.svg" />
            <img src="https://cdn.example.org/avatar-small.png" width="48" height="48" />
            <figure>
              <img srcset="https://cdn.example.org/scene-sm.jpg 400w, https://cdn.example.org/scene-hd.jpg 1200w" alt="Pixel Town" />
              <figcaption>Hand-dithered evening harbor scene</figcaption>
            </figure>
          </article>
        </body>
      </html>`;

    const extracted = extractWebArticleFromHtml(html, 'https://blog.example.org/post/1');
    expect(extracted.ogImage).toBe('https://cdn.example.org/hero-cover.jpg');
    expect(extracted.candidateImages.map((c) => c.url)).toEqual([
      'https://cdn.example.org/hero-cover.jpg',
      'https://cdn.example.org/scene-hd.jpg',
    ]);
    expect(extracted.candidateImages[1]?.caption).toBe('Hand-dithered evening harbor scene');
  });

  it('filters tiny/corrupt images, ranks high-res images, and supports host transform bridge', async () => {
    const tinyPng = makePngBytes(64, 64);
    const hdJpeg = makeJpegBytes(1200, 675);

    const mockFetch = (async (url: string) => {
      if (url.includes('tiny')) {
        return new Response(Buffer.from(tinyPng), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        });
      }
      if (url.includes('hd')) {
        return new Response(Buffer.from(hdJpeg), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }
      return new Response(null, { status: 404 });
    }) as unknown as typeof fetch;

    const { processed, rejected } = await processImageCandidates(
      [
        { url: 'https://img.example.org/broken.jpg', source: 'article' },
        { url: 'https://img.example.org/tiny.png', source: 'article' },
        { url: 'https://img.example.org/hd.jpg', caption: 'HD Scene', source: 'og' },
      ],
      {
        targetSlot: 'auto',
        maxImages: 1,
        fetchFn: mockFetch,
        transformImage: async (req) => ({
          dataUri: `data:image/jpeg;base64,${req.base64}`,
          width: 1160,
          height: 652,
          byteLength: 5120,
        }),
      },
    );

    expect(processed).toHaveLength(1);
    expect(processed[0]?.slot).toBe('landscape');
    expect(processed[0]?.tier).toBe('editorial');
    expect(processed[0]?.width).toBe(1160);
    expect(processed[0]?.height).toBe(652);
    expect(processed[0]?.inlined).toBe(true);
    expect(processed[0]?.url.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(rejected).toHaveLength(2);

    // Medium-small 360x220 image is accepted as 'thumbnail' tier and routed to compact 'square' slot
    const thumbPng = makePngBytes(360, 220);
    const subMinPng = makePngBytes(260, 160); // below 320x180 -> rejected!
    const tierFetch = (async (url: string) => {
      if (url.includes('thumb')) {
        return new Response(Buffer.from(thumbPng), {
          status: 200,
          headers: { 'content-type': 'image/png' },
        });
      }
      return new Response(Buffer.from(subMinPng), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      });
    }) as unknown as typeof fetch;

    const tierRes = await processImageCandidates(
      [
        { url: 'https://img.example.org/submin.png', source: 'article' },
        { url: 'https://img.example.org/thumb.png', source: 'article' },
      ],
      { fetchFn: tierFetch, maxImages: 1 },
    );
    expect(tierRes.rejected).toHaveLength(1);
    expect(tierRes.processed).toHaveLength(1);
    expect(tierRes.processed[0]?.tier).toBe('thumbnail');
    expect(tierRes.processed[0]?.slot).toBe('square');
  });

  it('infers editorial slots and matches pixel spot illustrations accurately', () => {
    expect(inferSlotFromDimensions(1600, 900)).toBe('landscape');
    expect(inferSlotFromDimensions(600, 900)).toBe('portrait');
    expect(inferSlotFromDimensions(800, 800)).toBe('square');
    expect(matchSpotIllustration(['独立游戏', 'Steam']).spotKind).toBe('game');
    expect(matchSpotIllustration(['开源', 'TypeScript']).spotKind).toBe('tech');
    expect(matchSpotIllustration(['排版设计']).spotKind).toBe('creative');
  });

  it('detects and strips raw git/cgit commit diff header noise', () => {
    const gitDump =
      'diff options authorAlice Ryhl 2025-11-11 14:23:32 +0000 committerGreg Kroah-Hartman 2025-11-26 13:26:59 +0100 commit3e0ae02ba831da2b707905f4e602e43f8507b8cc (patch) tree983030250bacc49c0a19defe73ce82118b72f42 parent1e9a37d35a0ea658df7b5d64889ec2bd529f46d6 downloadlinux-3e0ae02ba831da2b707905f4e602e43f8507b8cc.tar.';
    expect(isRawGitOrCodeHeaderNoise(gitDump)).toBe(true);
    expect(
      isRawGitOrCodeHeaderNoise(
        'This article explains how Rust memory safety interacts with Linux kernel driver boundaries in detail.',
      ),
    ).toBe(false);
  });
});
