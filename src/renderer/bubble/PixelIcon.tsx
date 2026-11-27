import type { LoadedUiAssets } from './uiAssets';

export interface PixelIconProps {
  ui: LoadedUiAssets;
  name: string;
  scale?: number;
  className?: string;
}

/**
 * Renders a crisp 16x16 icon from assets/ui/icons_pixel.png at an integer pixel multiple.
 */
export function PixelIcon({ ui, name, scale = 1, className }: PixelIconProps) {
  const rect = ui.manifest.icons.map[name];
  if (!rect) return null;

  const sheetSize = 64 * scale;
  return (
    <span
      aria-hidden="true"
      className={className ? `px-icon ${className}` : 'px-icon'}
      style={{
        display: 'inline-block',
        width: `${rect.w * scale}px`,
        height: `${rect.h * scale}px`,
        flexShrink: 0,
        backgroundImage: `url("${ui.iconsUrl}")`,
        backgroundRepeat: 'no-repeat',
        backgroundSize: `${sheetSize}px ${sheetSize}px`,
        backgroundPosition: `-${rect.x * scale}px -${rect.y * scale}px`,
        imageRendering: 'pixelated',
      }}
    />
  );
}
