import type { LoadedTreasureAssets } from '../pet/accessoryRenderer';
import { TreasureSpriteIcon } from './TreasureSpriteIcon';

export interface ParcelReadyBadgeProps {
  assets: LoadedTreasureAssets;
  count: number;
  offsetLeft?: boolean;
  onClick: () => void;
}

/**
 * Low-distraction gently bobbing pixel Mystery Stamp Parcel badge above the frog.
 * Automatically shifts left if an unclaimed Newspaper/Zine badge is also present.
 */
export function ParcelReadyBadge({
  assets,
  count,
  offsetLeft = false,
  onClick,
}: ParcelReadyBadgeProps) {
  return (
    <button
      type="button"
      className={`parcel-ready-badge${offsetLeft ? ' offset-left' : ''}`}
      data-interactive-ui="true"
      title={`累计打字已触发 ${count} 个免费「纪念邮票包」，点击立刻拆开！`}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
    >
      <TreasureSpriteIcon assets={assets} spriteId="ui_parcel" scale={2} />
      {count > 1 && <span className="parcel-ready-count">{count > 9 ? '9+' : count}</span>}
    </button>
  );
}
