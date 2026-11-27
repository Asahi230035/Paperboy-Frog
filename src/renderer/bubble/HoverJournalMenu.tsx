import type { CSSProperties } from 'react';
import { PixelIcon } from './PixelIcon';
import type { LoadedUiAssets } from './uiAssets';

export interface HoverJournalMenuProps {
  ui: LoadedUiAssets;
  visible: boolean;
  expanded: boolean;
  audioMuted: boolean;
  pendingCount: number;
  onToggleExpand: () => void;
  onClaimPending: () => void;
  onChat: () => void;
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
  pendingCount,
  onToggleExpand,
  onClaimPending,
  onChat,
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
          <button type="button" role="menuitem" onClick={onChat}>
            <PixelIcon ui={ui} name="frog_avatar_happy" scale={1} />
            <span>和小青蛙聊聊</span>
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
