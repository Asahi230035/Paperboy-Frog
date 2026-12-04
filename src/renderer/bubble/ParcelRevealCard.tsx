import type { CSSProperties } from 'react';
import {
  RARITY_LABELS,
  SLOT_LABELS,
  type TreasureDrawOutcome,
  type WearableSlot,
} from '@shared/index';
import type { LoadedTreasureAssets } from '../pet/accessoryRenderer';
import { TreasureSpriteIcon } from './TreasureSpriteIcon';
import type { LoadedUiAssets } from './uiAssets';

export interface ParcelRevealCardProps {
  ui: LoadedUiAssets;
  assets: LoadedTreasureAssets;
  outcome: TreasureDrawOutcome;
  remainingParcels: number;
  onEquip?: (slot: WearableSlot, itemId: string) => void;
  onOpenAnother?: () => void;
  onOpenTreasureTab: () => void;
  onClose: () => void;
}

/**
 * Compact 9-Slice vintage reveal card popped gently above the frog after opening a Stamp Parcel.
 */
export function ParcelRevealCard({
  ui,
  assets,
  outcome,
  remainingParcels,
  onEquip,
  onOpenAnother,
  onOpenTreasureTab,
  onClose,
}: ParcelRevealCardProps) {
  const isWearable = outcome.slot === 'head' || outcome.slot === 'desk' || outcome.slot === 'aura';
  const cardStyle = {
    '--bubble-mini-9slice': `url("${ui.bubbleMiniUrl}")`,
  } as CSSProperties;

  return (
    <div
      className={`parcel-reveal-card rarity-${outcome.rarity.toLowerCase()}`}
      data-interactive-ui="true"
      style={cardStyle}
      role="status"
      aria-live="polite"
    >
      <div className="parcel-reveal-top">
        <span className={`rarity-pill rarity-${outcome.rarity.toLowerCase()}`}>
          {outcome.rarity} · {RARITY_LABELS[outcome.rarity]}
        </span>
        <span className="parcel-reveal-slot">{SLOT_LABELS[outcome.slot]}</span>
        {outcome.isNew && <span className="parcel-new-tag">NEW</span>}
        <button
          type="button"
          className="parcel-reveal-close"
          aria-label="关闭"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <div className="parcel-reveal-body">
        <div className="parcel-reveal-icon-frame">
          <TreasureSpriteIcon assets={assets} spriteId={outcome.itemId} scale={3} />
        </div>
        <div className="parcel-reveal-info">
          <strong className="parcel-reveal-name">{outcome.name}</strong>
          <p className="parcel-reveal-flavor">{outcome.flavor}</p>
          {outcome.waxSealsGained > 0 && (
            <span className="parcel-reveal-seal">
              已拥有，转化为 +{outcome.waxSealsGained} 枚报社火漆印
            </span>
          )}
        </div>
      </div>

      <div className="parcel-reveal-actions">
        {isWearable && onEquip && (
          <button
            type="button"
            className="parcel-action-btn primary"
            onClick={() => onEquip(outcome.slot as WearableSlot, outcome.itemId)}
          >
            立即穿戴
          </button>
        )}
        {remainingParcels > 0 && onOpenAnother && (
          <button type="button" className="parcel-action-btn" onClick={onOpenAnother}>
            再拆 1 包 ({remainingParcels})
          </button>
        )}
        <button type="button" className="parcel-action-btn" onClick={onOpenTreasureTab}>
          百宝箱
        </button>
      </div>
    </div>
  );
}
