import type { LoadedTreasureAssets } from '../pet/accessoryRenderer';

export interface TreasureSpriteIconProps {
  assets: LoadedTreasureAssets | null;
  spriteId: string;
  scale?: number;
  locked?: boolean;
  className?: string;
}

/**
 * Renders a crisp integer-scaled 16x16 pixel sprite from `assets/ui/treasure_sprites.png`.
 */
export function TreasureSpriteIcon({
  assets,
  spriteId,
  scale = 2,
  locked = false,
  className,
}: TreasureSpriteIconProps) {
  if (!assets) return null;
  const rect = assets.manifest.map[spriteId];
  if (!rect) return null;

  const sheetW = assets.manifest.sheetWidth * scale;
  const sheetH = assets.manifest.sheetHeight * scale;

  return (
    <span
      aria-hidden="true"
      className={className ? `px-treasure-icon ${className}` : 'px-treasure-icon'}
      style={{
        display: 'inline-block',
        width: `${rect.w * scale}px`,
        height: `${rect.h * scale}px`,
        flexShrink: 0,
        backgroundImage: `url("${assets.sheetUrl}")`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${sheetW}px ${sheetH}px`,
        backgroundPosition: `-${rect.x * scale}px -${rect.y * scale}px`,
        imageRendering: 'pixelated',
        filter: locked ? 'brightness(0.18) sepia(0.35) opacity(0.38)' : undefined,
      }}
    />
  );
}
