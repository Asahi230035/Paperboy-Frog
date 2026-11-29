import { z } from 'zod';
import { buildAssetUrl } from './manifest';

export const TypeTilesAtlasSchema = z.object({
  id: z.string(),
  glyphWidth: z.number().int().positive(),
  glyphHeight: z.number().int().positive(),
  tile: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    glyphOffset: z.object({
      x: z.number().int(),
      y: z.number().int(),
    }),
    colors: z.object({
      outline: z.string(),
      edge: z.string(),
      face: z.string(),
      faceShade: z.string(),
      ink: z.string(),
      inkDelete: z.string(),
      inkEnter: z.string(),
    }),
  }),
  glyphs: z.record(z.array(z.string())),
});

export type TypeTilesAtlas = z.infer<typeof TypeTilesAtlasSchema>;

export async function loadTypeTilesAtlas(
  skinDir = 'sprites/default-frog',
): Promise<TypeTilesAtlas | null> {
  try {
    const res = await fetch(buildAssetUrl(`${skinDir}/type_tiles.json`));
    if (!res.ok) return null;
    return TypeTilesAtlasSchema.parse(await res.json());
  } catch {
    return null;
  }
}

/**
 * Computes a crisp 3-step retro pixel alpha fade in the final 35% of tile lifetime
 * (no smooth CSS opacity fade, matching Hi-bit aesthetic).
 */
export function computeSteppedTileAlpha(lifeMs: number, maxLifeMs: number): number {
  const progress = Math.min(1, Math.max(0, lifeMs / Math.max(1, maxLifeMs)));
  if (progress < 0.65) return 1;
  if (progress < 0.78) return 0.72;
  if (progress < 0.9) return 0.4;
  return 0.18;
}

/**
 * Renders a single 9x12 logical-pixel lead-type (活字铅块) tile snapped strictly
 * to the integer pixel grid (zero mixels).
 */
export function drawTypeTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  kind: 'key' | 'enter' | 'backspace' | 'space',
  lifeMs: number,
  maxLifeMs: number,
  atlas: TypeTilesAtlas,
  scale: number,
): void {
  const glyphKey =
    kind === 'enter'
      ? 'ENTER'
      : kind === 'backspace'
        ? 'BACKSPACE'
        : kind === 'space'
          ? 'SPACE'
          : label.toUpperCase();
  const glyph = atlas.glyphs[glyphKey];
  if (!glyph) return;

  const { width, height, glyphOffset, colors } = atlas.tile;
  const ox = Math.round(x - width / 2);
  const oy = Math.round(y - height / 2);
  const bodyH = height - 1;
  const alpha = computeSteppedTileAlpha(lifeMs, maxLifeMs);

  ctx.save();
  ctx.globalAlpha = alpha;

  // 1. Tile body (chamfered 1px corners + cream paper face + bottom/right shade + 1px wood/lead depth edge)
  for (let py = 0; py < bodyH; py += 1) {
    for (let px = 0; px < width; px += 1) {
      const isCorner = (px === 0 || px === width - 1) && (py === 0 || py === bodyH - 1);
      if (isCorner) continue;
      let fill = colors.face;
      if (px === 0 || px === width - 1 || py === 0 || py === bodyH - 1) {
        fill = colors.outline;
      } else if (py === bodyH - 2 || px === width - 2) {
        fill = colors.faceShade;
      }
      ctx.fillStyle = fill;
      ctx.fillRect((ox + px) * scale, (oy + py) * scale, scale, scale);
    }
  }
  ctx.fillStyle = colors.edge;
  ctx.fillRect((ox + 1) * scale, (oy + height - 1) * scale, (width - 2) * scale, scale);

  // 2. 5x7 hand-drawn pixel glyph
  const ink = kind === 'backspace' ? colors.inkDelete : colors.ink;
  ctx.fillStyle = ink;
  for (let gy = 0; gy < glyph.length; gy += 1) {
    const row = glyph[gy]!;
    for (let gx = 0; gx < row.length; gx += 1) {
      if (row[gx] === '#') {
        ctx.fillRect(
          (ox + glyphOffset.x + gx) * scale,
          (oy + glyphOffset.y + gy) * scale,
          scale,
          scale,
        );
      }
    }
  }

  ctx.restore();
}
