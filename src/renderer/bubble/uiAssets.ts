import { z } from 'zod';
import { buildAssetUrl } from '../pet/manifest';

const IconRectSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
});

export const UiManifestSchema = z.object({
  id: z.string(),
  version: z.string(),
  scaleDefault: z.number().int().positive().default(2),
  nineSlice: z.object({
    bubble: z.object({
      file: z.string(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      slice: z.number().int().positive(),
    }),
    bubbleMini: z.object({
      file: z.string(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
      slice: z.number().int().positive(),
    }),
    chip: z.object({
      file: z.string(),
      frameWidth: z.number().int().positive(),
      frameHeight: z.number().int().positive(),
      slice: z.number().int().positive(),
      states: z.object({
        default: z.number().int().nonnegative(),
        hover: z.number().int().nonnegative(),
        pressed: z.number().int().nonnegative(),
      }),
    }),
  }),
  tails: z.object({
    file: z.string(),
    cellSize: z.number().int().positive(),
    directions: z.object({
      down: z.number().int().nonnegative(),
      up: z.number().int().nonnegative(),
      left: z.number().int().nonnegative(),
      right: z.number().int().nonnegative(),
    }),
  }),
  icons: z.object({
    file: z.string(),
    cellSize: z.number().int().positive(),
    map: z.record(IconRectSchema),
  }),
});

export type UiManifest = z.infer<typeof UiManifestSchema>;
export type PixelIconName =
  | 'frog_avatar_happy'
  | 'frog_avatar_think'
  | 'badge_hold_envelope'
  | 'topic_tech'
  | 'topic_game'
  | 'topic_design'
  | 'topic_surprise'
  | 'time_clock'
  | 'format_newspaper'
  | 'format_zine'
  | 'format_auto'
  | 'send_plane'
  | 'vote_up'
  | 'vote_down'
  | 'thinking_leaf'
  | 'menu_settings';

export interface LoadedUiAssets {
  manifest: UiManifest;
  bubbleUrl: string;
  bubbleMiniUrl: string;
  tailsUrl: string;
  iconsUrl: string;
  chipFrames: {
    default: string;
    hover: string;
    pressed: string;
  };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load UI image: ${url}`));
    img.src = url;
  });
}

function sliceVerticalFrame(
  img: HTMLImageElement,
  frameWidth: number,
  frameHeight: number,
  frameIndex: number,
): string {
  const canvas = document.createElement('canvas');
  canvas.width = frameWidth;
  canvas.height = frameHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    img,
    0,
    frameIndex * frameHeight,
    frameWidth,
    frameHeight,
    0,
    0,
    frameWidth,
    frameHeight,
  );
  return canvas.toDataURL('image/png');
}

export async function loadUiAssets(): Promise<LoadedUiAssets> {
  const manifestUrl = buildAssetUrl('ui/ui_manifest.json');
  const res = await fetch(manifestUrl);
  if (!res.ok) {
    throw new Error(`Failed to load UI manifest (${res.status}): ${manifestUrl}`);
  }
  const manifest = UiManifestSchema.parse(await res.json());

  const bubbleUrl = buildAssetUrl(`ui/${manifest.nineSlice.bubble.file}`);
  const bubbleMiniUrl = buildAssetUrl(`ui/${manifest.nineSlice.bubbleMini.file}`);
  const tailsUrl = buildAssetUrl(`ui/${manifest.tails.file}`);
  const iconsUrl = buildAssetUrl(`ui/${manifest.icons.file}`);
  const chipSheetUrl = buildAssetUrl(`ui/${manifest.nineSlice.chip.file}`);

  const chipImg = await loadImage(chipSheetUrl);
  const { frameWidth, frameHeight, states } = manifest.nineSlice.chip;

  return {
    manifest,
    bubbleUrl,
    bubbleMiniUrl,
    tailsUrl,
    iconsUrl,
    chipFrames: {
      default: sliceVerticalFrame(chipImg, frameWidth, frameHeight, states.default),
      hover: sliceVerticalFrame(chipImg, frameWidth, frameHeight, states.hover),
      pressed: sliceVerticalFrame(chipImg, frameWidth, frameHeight, states.pressed),
    },
  };
}
