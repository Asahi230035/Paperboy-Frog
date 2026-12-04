import { useEffect, useRef } from 'react';
import type { EquippedLoadout } from '@shared/types';
import {
  drawEquippedDeskProp,
  drawEquippedHeadAccessory,
  type LoadedTreasureAssets,
} from './accessoryRenderer';
import type { FacingDirection } from './hfsm';
import type {
  FishingLootKind,
  FishingLootPopup,
  PixelTheaterSnapshot,
  TheaterParticle,
} from './pixelTheater';
import type { LoadedSpritePack } from './spriteLoader';
import { drawTypeTile } from './typeTiles';

export interface PixelFrogCanvasProps {
  pack: LoadedSpritePack;
  clipName: string;
  frameIndex: number;
  facing: FacingDirection;
  hopOffsetY: number;
  theater: PixelTheaterSnapshot;
  treasureAssets?: LoadedTreasureAssets | null;
  equipped?: EquippedLoadout;
  scale?: number;
}

/**
 * Helper drawing a 1x logical pixel block snapped strictly to integer scale (zero mixels).
 */
function pxRect(
  ctx: CanvasRenderingContext2D,
  lx: number,
  ly: number,
  lw: number,
  lh: number,
  scale: number,
  color: string,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(lx) * scale, Math.round(ly) * scale, lw * scale, lh * scale);
}

function drawBitmap(
  ctx: CanvasRenderingContext2D,
  originX: number,
  originY: number,
  rows: readonly string[],
  palette: Record<string, string>,
  scale: number,
): void {
  const ox = Math.round(originX);
  const oy = Math.round(originY);
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r]!;
    for (let c = 0; c < row.length; c += 1) {
      const ch = row[c]!;
      const color = palette[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect((ox + c) * scale, (oy + r) * scale, scale, scale);
    }
  }
}

const HEART_BITMAP = ['.RR.RR.', 'RWRRRrR', 'RRRRRrR', '.RRRRr.', '..RRr..', '...r...'] as const;

const ZZZ_BITMAP = ['OOOOO', 'OCCC.', '..OC.', '.OC..', 'OOOOO'] as const;

const OIL_LAMP_BITMAP = [
  '...KK...',
  '..KBBK..',
  '.KGGGGK.',
  '.KGFFGK.',
  '.KGYYGK.',
  '.KGGGGK.',
  '..KBBK..',
  '.KBBBBK.',
  'KDDDDDDK',
] as const;

const LOOT_BITMAPS: Record<
  FishingLootKind,
  { rows: readonly string[]; palette: Record<string, string> }
> = {
  gold_fish: {
    rows: ['..OOOO...', '.OYYYYO.O', 'OYKYYYYOO', 'OYYYYYYYO', '.OYYYYO.O', '..OOOO...'],
    palette: { O: '#4A2B1D', Y: '#F4A236', K: '#1E1D1B' },
  },
  bottle: {
    rows: ['..CC..', '..OO..', '.OGGO.', 'OGPPGO', 'OGPPGO', 'OGGGGO', '.OOOO.'],
    palette: { C: '#A67449', O: '#2C4A52', G: '#A8DCE7', P: '#FAF5EA' },
  },
  mini_paper: {
    rows: ['.OOOOOO.', 'OPPPPPP0', 'OPKKPPPO', 'OPPPPRRO', 'OPKKPPPO', '.OOOOOO.'],
    palette: { O: '#332B24', P: '#FAF5EA', K: '#655E53', R: '#B84233', '0': '#332B24' },
  },
  clover: {
    rows: ['.GG.GG.', 'GLLGLLG', '.GGDGG.', 'GLLGLLG', '.GG.GG.', '...D...', '..D....'],
    palette: { G: '#3E6B4F', L: '#8BB97B', D: '#244A34' },
  },
};

function drawNightOilLamp(
  ctx: CanvasRenderingContext2D,
  lampX: number,
  lampY: number,
  clockMs: number,
  scale: number,
): void {
  const flicker = Math.floor(clockMs / 280) % 2 === 0;
  // Soft stepped pixel amber halo (zero blurry gradients to preserve Hi-bit look)
  ctx.save();
  ctx.globalAlpha = flicker ? 0.14 : 0.1;
  pxRect(ctx, lampX - 7, lampY - 5, 22, 19, scale, '#F5C96B');
  ctx.globalAlpha = flicker ? 0.22 : 0.16;
  pxRect(ctx, lampX - 4, lampY - 2, 16, 13, scale, '#FFE082');
  ctx.restore();

  drawBitmap(
    ctx,
    lampX,
    lampY,
    OIL_LAMP_BITMAP,
    {
      K: '#332B24',
      B: '#B8894B',
      D: '#7D5A30',
      G: '#FFF4D2',
      F: flicker ? '#FF9F43' : '#FFBE5C',
      Y: flicker ? '#FFF7B2' : '#FFE066',
    },
    scale,
  );
}

function drawParticle(ctx: CanvasRenderingContext2D, p: TheaterParticle, scale: number): void {
  const progress = Math.min(1, Math.max(0, p.lifeMs / p.maxLifeMs));
  const alpha = progress > 0.72 ? Math.max(0, 1 - (progress - 0.72) / 0.28) : 1;

  ctx.save();
  ctx.globalAlpha = alpha;

  if (p.kind === 'heart') {
    drawBitmap(
      ctx,
      p.x - 3,
      p.y - 3,
      HEART_BITMAP,
      {
        R: p.color,
        r: '#9C2D2D',
        W: p.secondaryColor ?? '#FFF5F5',
      },
      scale,
    );
  } else if (p.kind === 'zzz') {
    drawBitmap(
      ctx,
      p.x - 2,
      p.y - 2,
      ZZZ_BITMAP,
      {
        C: p.color,
        O: p.secondaryColor ?? '#3B4A62',
      },
      scale,
    );
  } else if (p.kind === 'sparkle') {
    const big = Math.floor(p.lifeMs / 160) % 2 === 0;
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    pxRect(ctx, x, y, 1, 1, scale, '#FFFFFF');
    pxRect(ctx, x - 1, y, 1, 1, scale, p.color);
    pxRect(ctx, x + 1, y, 1, 1, scale, p.color);
    pxRect(ctx, x, y - 1, 1, 1, scale, p.color);
    pxRect(ctx, x, y + 1, 1, 1, scale, p.color);
    if (big) {
      pxRect(ctx, x - 2, y, 1, 1, scale, p.color);
      pxRect(ctx, x + 2, y, 1, 1, scale, p.color);
      pxRect(ctx, x, y - 2, 1, 1, scale, p.color);
      pxRect(ctx, x, y + 2, 1, 1, scale, p.color);
    }
  } else if (p.kind === 'petal') {
    const flip = Math.floor(p.lifeMs / 240) % 2 === 0;
    const x = Math.round(p.x);
    const y = Math.round(p.y);
    pxRect(ctx, x, y, 2, 1, scale, p.color);
    pxRect(ctx, x + (flip ? 1 : -1), y + 1, 2, 1, scale, p.secondaryColor ?? p.color);
  } else if (p.kind === 'splash') {
    pxRect(ctx, p.x, p.y, 2, 2, scale, p.color);
  } else {
    pxRect(ctx, p.x, p.y, 2, 2, scale, p.color);
  }

  ctx.restore();
}

function drawFishingLoot(
  ctx: CanvasRenderingContext2D,
  loot: FishingLootPopup,
  scale: number,
): void {
  const def = LOOT_BITMAPS[loot.kind];
  const progress = Math.min(1, loot.lifeMs / loot.maxLifeMs);
  const alpha = progress > 0.78 ? Math.max(0, 1 - (progress - 0.78) / 0.22) : 1;
  ctx.save();
  ctx.globalAlpha = alpha;
  drawBitmap(ctx, loot.x - 4, loot.y - 4, def.rows, def.palette, scale);
  ctx.restore();
}

/**
 * Crisp integer-scaled Canvas 2D renderer (imageSmoothingEnabled = false, zero mixels)
 * combining the 96x96 Hi-bit sprite sheets with aligned pixel theater props & particles.
 */
export function PixelFrogCanvas({
  pack,
  clipName,
  frameIndex,
  facing,
  hopOffsetY,
  theater,
  treasureAssets,
  equipped,
  scale,
}: PixelFrogCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const effectiveScale = scale ?? pack.manifest.defaultScale;
  const width = pack.manifest.cellWidth * effectiveScale;
  const height = pack.manifest.cellHeight * effectiveScale;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;

    const isTypingClip = clipName.startsWith('type_');

    // 1. Background layer: nighttime cozy vintage oil lamp & companion-mode desk prop
    if (theater.isNight) {
      const lampX = facing === 'left' ? 73 : 15;
      drawNightOilLamp(ctx, lampX, pack.manifest.pivot.y - 9, theater.clockMs, effectiveScale);
    }
    if (treasureAssets && equipped?.desk && !isTypingClip) {
      drawEquippedDeskProp(
        ctx,
        treasureAssets,
        equipped.desk,
        clipName,
        facing,
        theater.clockMs,
        effectiveScale,
      );
    }

    // 2. Main character sprite layer (exact 96x96 pixel art frame)
    const clip = pack.manifest.clips[clipName] ?? pack.manifest.clips.idle_breathe;
    if (clip) {
      const sheet = pack.sheets[clip.sheet];
      if (sheet) {
        const { cellWidth, cellHeight } = pack.manifest;
        const safeFrame = ((frameIndex % clip.frames) + clip.frames) % clip.frames;
        const sx = safeFrame * cellWidth;
        const sy = clip.row * cellHeight;

        ctx.save();
        const snappedHopY = Math.round(hopOffsetY / effectiveScale) * effectiveScale;
        if (facing === 'left') {
          ctx.translate(width, snappedHopY);
          ctx.scale(-1, 1);
          ctx.drawImage(sheet.image, sx, sy, cellWidth, cellHeight, 0, 0, width, height);
        } else {
          ctx.drawImage(sheet.image, sx, sy, cellWidth, cellHeight, 0, snappedHopY, width, height);
        }
        ctx.restore();
      }
    }

    // 2.5 Wearable accessory overlays (typing-mode foreground desk prop + cap-top head accessory)
    if (treasureAssets && equipped?.desk && isTypingClip) {
      drawEquippedDeskProp(
        ctx,
        treasureAssets,
        equipped.desk,
        clipName,
        facing,
        theater.clockMs,
        effectiveScale,
      );
    }
    if (treasureAssets && equipped?.head) {
      drawEquippedHeadAccessory(
        ctx,
        treasureAssets,
        equipped.head,
        clipName,
        facing,
        hopOffsetY,
        effectiveScale,
        width,
      );
    }

    // 3. Foreground layer: nighttime fireflies, fishing loot popups, and pixel particles
    for (const ff of theater.fireflies) {
      const pulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(theater.clockMs * 0.005 + ff.phase));
      ctx.save();
      ctx.globalAlpha = pulse * 0.35;
      pxRect(ctx, ff.x - 1, ff.y - 1, 3, 3, effectiveScale, '#FFE082');
      ctx.globalAlpha = pulse;
      pxRect(ctx, ff.x, ff.y, 1, 1, effectiveScale, '#FFF9C4');
      ctx.restore();
    }

    if (theater.fishingLoot) {
      drawFishingLoot(ctx, theater.fishingLoot, effectiveScale);
    }

    for (const p of theater.particles) {
      if (p.lifeMs >= p.maxLifeMs) continue;
      drawParticle(ctx, p, effectiveScale);
    }

    if (pack.typeTiles && theater.typeTiles.length > 0) {
      for (const tile of theater.typeTiles) {
        if (tile.lifeMs >= tile.maxLifeMs) continue;
        drawTypeTile(
          ctx,
          tile.x,
          tile.y,
          tile.label,
          tile.kind,
          tile.lifeMs,
          tile.maxLifeMs,
          pack.typeTiles,
          effectiveScale,
        );
      }
    }
  }, [
    pack,
    clipName,
    frameIndex,
    facing,
    hopOffsetY,
    theater,
    treasureAssets,
    equipped,
    width,
    height,
    effectiveScale,
  ]);

  return (
    <canvas
      ref={canvasRef}
      width={width}
      height={height}
      className="frog-canvas"
      style={{
        width: `${width}px`,
        height: `${height}px`,
        imageRendering: 'pixelated',
        display: 'block',
        pointerEvents: 'none',
      }}
    />
  );
}
