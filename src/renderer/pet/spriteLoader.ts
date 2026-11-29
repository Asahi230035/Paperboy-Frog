import { buildAssetUrl, SpriteManifestSchema, type SpriteManifest } from './manifest';
import { loadTypeTilesAtlas, type TypeTilesAtlas } from './typeTiles';

export interface LoadedSheet {
  image: HTMLImageElement;
  width: number;
  height: number;
  /** Pre-extracted RGBA pixels at 1x logical sprite resolution for O(1) alpha hit-testing */
  pixels: Uint8ClampedArray;
}

export interface LoadedSpritePack {
  manifest: SpriteManifest;
  sheets: Record<string, LoadedSheet>;
  typeTiles: TypeTilesAtlas | null;
  hitTestPixel(
    clipName: string,
    frameIndex: number,
    localX: number,
    localY: number,
    flipX: boolean,
    alphaThreshold?: number,
  ): boolean;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load sprite image: ${url}`));
    img.src = url;
  });
}

function extractPixels(img: HTMLImageElement): Uint8ClampedArray {
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return new Uint8ClampedArray(img.naturalWidth * img.naturalHeight * 4);
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
}

export async function loadSpritePack(skinDir = 'sprites/default-frog'): Promise<LoadedSpritePack> {
  const manifestUrl = buildAssetUrl(`${skinDir}/manifest.json`);
  const res = await fetch(manifestUrl);
  if (!res.ok) {
    throw new Error(`Failed to load sprite manifest (${res.status}): ${manifestUrl}`);
  }
  const manifest = SpriteManifestSchema.parse(await res.json());

  const sheets: Record<string, LoadedSheet> = {};
  const [, typeTiles] = await Promise.all([
    Promise.all(
      Object.entries(manifest.sheets).map(async ([sheetKey, fileName]) => {
        const img = await loadImage(buildAssetUrl(`${skinDir}/${fileName}`));
        sheets[sheetKey] = {
          image: img,
          width: img.naturalWidth,
          height: img.naturalHeight,
          pixels: extractPixels(img),
        };
      }),
    ),
    loadTypeTilesAtlas(skinDir),
  ]);

  const hitTestPixel: LoadedSpritePack['hitTestPixel'] = (
    clipName,
    frameIndex,
    localX,
    localY,
    flipX,
    alphaThreshold = 10,
  ) => {
    const clip = manifest.clips[clipName];
    if (!clip) return false;
    const sheet = sheets[clip.sheet];
    if (!sheet) return false;

    const { cellWidth, cellHeight } = manifest;
    const cellX = Math.floor(localX);
    const cellY = Math.floor(localY);
    if (cellX < 0 || cellY < 0 || cellX >= cellWidth || cellY >= cellHeight) {
      return false;
    }

    const sampleX = flipX ? cellWidth - 1 - cellX : cellX;
    const safeFrame = ((frameIndex % clip.frames) + clip.frames) % clip.frames;
    const sheetX = safeFrame * cellWidth + sampleX;
    const sheetY = clip.row * cellHeight + cellY;
    if (sheetX < 0 || sheetY < 0 || sheetX >= sheet.width || sheetY >= sheet.height) {
      return false;
    }

    const alphaIdx = (sheetY * sheet.width + sheetX) * 4 + 3;
    const alpha = sheet.pixels[alphaIdx] ?? 0;
    return alpha > alphaThreshold;
  };

  return {
    manifest,
    sheets,
    typeTiles,
    hitTestPixel,
  };
}
