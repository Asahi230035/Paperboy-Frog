import { PixelIcon } from './PixelIcon';
import type { LoadedUiAssets } from './uiAssets';

export interface HoldPaperBadgeProps {
  ui: LoadedUiAssets;
  count?: number;
  onClick: () => void;
}

/**
 * Low-distraction gently bobbing pixel envelope icon above the frog when an edition is ready to claim.
 * Shows a retro count badge when multiple unclaimed editions are queued.
 */
export function HoldPaperBadge({ ui, count = 1, onClick }: HoldPaperBadgeProps) {
  return (
    <button
      type="button"
      className="hold-paper-badge"
      data-interactive-ui="true"
      title={
        count > 1 ? `有 ${count} 期新刊物待领取，点击小青蛙领取` : '新刊物已备好，点击小青蛙领取'
      }
      onClick={onClick}
    >
      <PixelIcon ui={ui} name="badge_hold_envelope" scale={2} />
      {count > 1 && <span className="hold-paper-count">{count > 9 ? '9+' : count}</span>}
    </button>
  );
}
