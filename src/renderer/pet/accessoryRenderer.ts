import { z } from 'zod';
import type { FacingDirection } from './hfsm';
import { buildAssetUrl } from './manifest';

const SpriteRectSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
});

export const TreasureManifestSchema = z.object({
  id: z.string(),
  version: z.string(),
  file: z.string(),
  sheetWidth: z.number().int().positive(),
  sheetHeight: z.number().int().positive(),
  cellSize: z.number().int().positive(),
  map: z.record(SpriteRectSchema),
});

export type TreasureManifest = z.infer<typeof TreasureManifestSchema>;

export interface LoadedTreasureAssets {
  manifest: TreasureManifest;
  sheetUrl: string;
  sheetImage: HTMLImageElement;
}

export interface HeadAnchor {
  /** Cap crown logical X when facing right (on 96x96 canvas). */
  x: number;
  /** Cap crown logical Y (top of cap button). */
  y: number;
}

/**
 * Measured cap-crown anchor coordinates for every clip in `assets/sprites/default-frog/manifest.json`
 * when facing right on the 96x96 logical pixel grid.
 */
export const CLIP_HEAD_ANCHORS: Readonly<Record<string, HeadAnchor>> = {
  idle_breathe: { x: 51, y: 25 },
  walk_right: { x: 47, y: 25 },
  hop_right: { x: 47, y: 26 },
  react_click: { x: 48, y: 33 },
  drag_dangle: { x: 41, y: 12 },
  fish_enter: { x: 51, y: 25 },
  fish_loop: { x: 38, y: 27 },
  fish_catch: { x: 40, y: 27 },
  fish_exit: { x: 43, y: 25 },
  nap_enter: { x: 47, y: 35 },
  nap_loop: { x: 58, y: 36 },
  nap_exit: { x: 49, y: 33 },
  read_paper: { x: 49, y: 34 },
  hold_paper: { x: 47, y: 25 },
  deliver_gift: { x: 50, y: 25 },
  react_happy: { x: 51, y: 23 },
  react_note: { x: 45, y: 26 },
  react_confused: { x: 54, y: 26 },
  search_peek: { x: 51, y: 30 },
  type_enter: { x: 48, y: 24 },
  type_ready: { x: 35, y: 28 },
  type_tap: { x: 35, y: 28 },
  type_burst: { x: 35, y: 28 },
  type_return: { x: 35, y: 27 },
  type_exit: { x: 38, y: 26 },
  type_doze: { x: 35, y: 30 },
};

const HEAD_ITEM_OFFSETS: Readonly<Record<string, { dx: number; dy: number }>> = {
  head_clover: { dx: 0, dy: 2 },
  head_sprout: { dx: 0, dy: 2 },
  head_press_card: { dx: 8, dy: 6 },
  head_sakura: { dx: 0, dy: 3 },
  head_duckling: { dx: 0, dy: 2 },
  head_star_crown: { dx: 0, dy: 3 },
};

const TYPING_CLIPS = new Set<string>([
  'type_enter',
  'type_ready',
  'type_tap',
  'type_burst',
  'type_return',
  'type_exit',
  'type_doze',
]);

let cachedAssetsPromise: Promise<LoadedTreasureAssets> | null = null;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load treasure sprite sheet: ${url}`));
    img.src = url;
  });
}

export async function loadTreasureAssets(): Promise<LoadedTreasureAssets> {
  if (cachedAssetsPromise) return cachedAssetsPromise;
  cachedAssetsPromise = (async () => {
    const manifestUrl = buildAssetUrl('ui/treasure_manifest.json');
    const res = await fetch(manifestUrl);
    if (!res.ok) {
      throw new Error(`Failed to load treasure manifest (${res.status}): ${manifestUrl}`);
    }
    const manifest = TreasureManifestSchema.parse(await res.json());
    const sheetUrl = buildAssetUrl(`ui/${manifest.file}`);
    const sheetImage = await loadImage(sheetUrl);
    return { manifest, sheetUrl, sheetImage };
  })().catch((err) => {
    cachedAssetsPromise = null;
    throw err;
  });
  return cachedAssetsPromise;
}

/**
 * Draws the equipped head accessory snapped to integer logical pixel coordinates on the 96x96 canvas.
 */
export function drawEquippedHeadAccessory(
  ctx: CanvasRenderingContext2D,
  assets: LoadedTreasureAssets,
  itemId: string,
  clipName: string,
  facing: FacingDirection,
  hopOffsetY: number,
  scale: number,
  canvasWidth: number,
): void {
  const rect = assets.manifest.map[itemId];
  if (!rect) return;

  const anchor = CLIP_HEAD_ANCHORS[clipName] ?? CLIP_HEAD_ANCHORS.idle_breathe!;
  const fine = HEAD_ITEM_OFFSETS[itemId] ?? { dx: 0, dy: 2 };
  const lx = Math.round(anchor.x - rect.w / 2 + fine.dx);
  const ly = Math.round(anchor.y - 14 + fine.dy);
  const snappedHopY = Math.round(hopOffsetY / scale) * scale;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  if (facing === 'left') {
    ctx.translate(canvasWidth, snappedHopY);
    ctx.scale(-1, 1);
    ctx.drawImage(
      assets.sheetImage,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      lx * scale,
      ly * scale,
      rect.w * scale,
      rect.h * scale,
    );
  } else {
    ctx.drawImage(
      assets.sheetImage,
      rect.x,
      rect.y,
      rect.w,
      rect.h,
      lx * scale,
      ly * scale + snappedHopY,
      rect.w * scale,
      rect.h * scale,
    );
  }
  ctx.restore();
}

/**
 * Draws the equipped desk companion prop beside the frog (opposite the nighttime oil lamp in
 * companion mode, or cozily beside the typewriter in typing mode).
 */
export function drawEquippedDeskProp(
  ctx: CanvasRenderingContext2D,
  assets: LoadedTreasureAssets,
  itemId: string,
  clipName: string,
  facing: FacingDirection,
  clockMs: number,
  scale: number,
): void {
  const rect = assets.manifest.map[itemId];
  if (!rect) return;

  const isTyping = TYPING_CLIPS.has(clipName);
  let lx: number;
  let ly: number;

  if (isTyping) {
    lx = 79;
    ly = 75;
  } else {
    // Companion mode: keep opposite the night oil lamp (lamp is at x=15 when facing right, x=73 when left)
    lx = facing === 'left' ? 7 : 74;
    ly = 74;
  }

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    assets.sheetImage,
    rect.x,
    rect.y,
    rect.w,
    rect.h,
    lx * scale,
    ly * scale,
    rect.w * scale,
    rect.h * scale,
  );

  // Subtle 2-frame pixel shimmer for teacup steam or gramophone note twinkle
  if (itemId === 'desk_teacup' && Math.floor(clockMs / 460) % 2 === 1) {
    ctx.fillStyle = '#F4EAD8';
    ctx.fillRect((lx + 7) * scale, (ly - 1) * scale, scale, scale);
  } else if (itemId === 'desk_gramophone' && Math.floor(clockMs / 520) % 2 === 0) {
    ctx.fillStyle = '#F2D28B';
    ctx.fillRect((lx + 11) * scale, (ly - 1) * scale, scale, scale);
  }
  ctx.restore();
}
