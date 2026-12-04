import type { CSSProperties } from 'react';
import type { PetMode } from '@shared/types';
import { PixelIcon } from './PixelIcon';
import type { LoadedUiAssets } from './uiAssets';

export interface HoverJournalMenuProps {
  ui: LoadedUiAssets;
  visible: boolean;
  expanded: boolean;
  audioMuted: boolean;
  petMode: PetMode;
  pendingCount: number;
  pendingParcelCount: number;
  spendableKeystrokes: number;
  onToggleExpand: () => void;
  onClaimPending: () => void;
  onOpenParcel: () => void;
  onDrawFortune: () => void;
  onOpenTreasureBox: () => void;
  onChat: () => void;
  onToggleTypingMode: () => void;
  onPetFrog: () => void;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onResetPosition: () => void;
  onQuit: () => void;
}

/**
 * Low-distraction hover/right-click pixel journal button beside the frog.
 * Hidden by default; appears gently when cursor approaches the frog.
 */
export function HoverJournalMenu({
  ui,
  visible,
  expanded,
  audioMuted,
  petMode,
  pendingCount,
  pendingParcelCount,
  spendableKeystrokes,
  onToggleExpand,
  onClaimPending,
  onOpenParcel,
  onDrawFortune,
  onOpenTreasureBox,
  onChat,
  onToggleTypingMode,
  onPetFrog,
  onToggleMute,
  onOpenSettings,
  onResetPosition,
  onQuit,
}: HoverJournalMenuProps) {
  if (!visible && !expanded) return null;

  const menuStyle = {
    '--bubble-mini-9slice': `url("${ui.bubbleMiniUrl}")`,
  } as CSSProperties;

  return (
    <div className="hover-journal-wrap" data-interactive-ui="true" style={menuStyle}>
      <button
        type="button"
        className="hover-journal-btn"
        title="青蛙手账菜单"
        onClick={onToggleExpand}
      >
        <PixelIcon ui={ui} name="menu_settings" scale={1} />
      </button>

      {expanded && (
        <div className="hover-journal-popover" role="menu">
          {pendingCount > 0 && (
            <>
              <button type="button" role="menuitem" className="highlight" onClick={onClaimPending}>
                <PixelIcon ui={ui} name="badge_hold_envelope" scale={1} />
                <span>领取新刊 ({pendingCount})</span>
              </button>
              <div className="hover-journal-sep" />
            </>
          )}
          {pendingParcelCount > 0 && (
            <>
              <button type="button" role="menuitem" className="highlight" onClick={onOpenParcel}>
                <PixelIcon ui={ui} name="topic_surprise" scale={1} />
                <span>拆开纪念邮票包 ({pendingParcelCount})</span>
              </button>
              <div className="hover-journal-sep" />
            </>
          )}
          <button type="button" role="menuitem" onClick={onChat}>
            <PixelIcon ui={ui} name="frog_avatar_happy" scale={1} />
            <span>和小青蛙聊聊</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={petMode === 'typing' ? 'highlight' : undefined}
            onClick={onToggleTypingMode}
          >
            <PixelIcon ui={ui} name="format_newspaper" scale={1} />
            <span>{petMode === 'typing' ? '结束打字陪伴' : '开启打字陪伴'}</span>
          </button>
          <button type="button" role="menuitem" onClick={onOpenTreasureBox}>
            <PixelIcon ui={ui} name="topic_game" scale={1} />
            <span>百宝箱与换装 ({spendableKeystrokes}点)</span>
          </button>
          <button type="button" role="menuitem" onClick={onDrawFortune}>
            <PixelIcon ui={ui} name="topic_design" scale={1} />
            <span>今日报社抽签</span>
          </button>
          <button type="button" role="menuitem" onClick={onPetFrog}>
            <PixelIcon ui={ui} name="vote_up" scale={1} />
            <span>摸摸小青蛙</span>
          </button>
          <button type="button" role="menuitem" onClick={onToggleMute}>
            <PixelIcon ui={ui} name="topic_surprise" scale={1} />
            <span>{audioMuted ? '开启像素音效' : '静音像素音效'}</span>
          </button>
          <button type="button" role="menuitem" onClick={onOpenSettings}>
            <PixelIcon ui={ui} name="menu_settings" scale={1} />
            <span>打开报社手账设置</span>
          </button>
          <button type="button" role="menuitem" onClick={onResetPosition}>
            <PixelIcon ui={ui} name="time_clock" scale={1} />
            <span>重置小青蛙到桌角</span>
          </button>
          <div className="hover-journal-sep" />
          <button type="button" role="menuitem" className="danger" onClick={onQuit}>
            <span>退出 Paperboy Frog</span>
          </button>
        </div>
      )}
    </div>
  );
}
