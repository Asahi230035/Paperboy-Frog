import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { BubbleDirection, ChatMode, PetMode, QuickReply } from '@shared/types';
import type { SoundEffectId } from '../audio/soundManager';
import { PixelIcon } from './PixelIcon';
import type { LoadedUiAssets } from './uiAssets';

export interface BubbleHistoryItem {
  id: string;
  role: 'user' | 'frog';
  text: string;
  toolActivities?: string[];
}

export interface EditorialLiveProgress {
  stage: string;
  percent: number;
  message: string;
}

export interface GuidedBubbleProps {
  ui: LoadedUiAssets;
  side: BubbleDirection;
  personaName: string;
  mode: ChatMode;
  petMode?: PetMode;
  onChangeMode: (mode: ChatMode) => void;
  onToggleTypingMode?: () => void;
  history: readonly BubbleHistoryItem[];
  message: string;
  quickReplies: QuickReply[];
  thinking: boolean;
  activeProgress?: EditorialLiveProgress | null;
  autoCloseMs?: number;
  onSelectQuickReply: (reply: QuickReply) => void;
  onSubmitText: (text: string) => void;
  onClose: () => void;
  onPlaySound?: (effect: SoundEffectId) => void;
}

/**
 * Maps bubble position relative to frog to the tail sprite pointing back toward the frog.
 */
function resolveTailDirection(side: BubbleDirection): 'down' | 'up' | 'left' | 'right' {
  switch (side) {
    case 'top':
      return 'down';
    case 'bottom':
      return 'up';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
  }
}

export function GuidedBubble({
  ui,
  side,
  personaName,
  mode,
  petMode = 'companion',
  onChangeMode,
  onToggleTypingMode,
  history,
  message,
  quickReplies,
  thinking,
  activeProgress,
  autoCloseMs,
  onSelectQuickReply,
  onSubmitText,
  onClose,
  onPlaySound,
}: GuidedBubbleProps) {
  const [visibleChars, setVisibleChars] = useState(0);
  const [inputText, setInputText] = useState('');
  const [hovered, setHovered] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  // Gentle typewriter reveal on latest frog message; clicking reveals immediately
  useEffect(() => {
    if (thinking) {
      setVisibleChars(0);
      return;
    }
    setVisibleChars(0);
    if (!message) return;

    const timer = window.setInterval(() => {
      setVisibleChars((prev) => {
        if (prev >= message.length) {
          window.clearInterval(timer);
          return message.length;
        }
        return prev + 2;
      });
    }, 20);

    return () => window.clearInterval(timer);
  }, [message, thinking]);

  // Keep conversation scrolled to bottom as new turns or tool updates arrive
  useEffect(() => {
    const el = bodyRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [history.length, visibleChars, thinking, activeProgress?.message]);

  // Auto-hide countdown after a completed turn; pauses when hovering or typing
  useEffect(() => {
    if (!autoCloseMs || thinking || hovered || inputFocused || inputText.trim().length > 0) {
      return;
    }
    if (visibleChars < message.length) {
      return;
    }
    const timer = window.setTimeout(() => {
      onClose();
    }, autoCloseMs);
    return () => window.clearTimeout(timer);
  }, [
    autoCloseMs,
    thinking,
    hovered,
    inputFocused,
    inputText,
    visibleChars,
    message.length,
    onClose,
  ]);

  const tailDir = resolveTailDirection(side);
  const tailIndex = ui.manifest.tails.directions[tailDir];
  const tailScale = 2;
  const tailCell = ui.manifest.tails.cellSize * tailScale;

  const bubbleVars = {
    '--bubble-9slice': `url("${ui.bubbleUrl}")`,
    '--chip-default': `url("${ui.chipFrames.default}")`,
    '--chip-hover': `url("${ui.chipFrames.hover}")`,
    '--chip-pressed': `url("${ui.chipFrames.pressed}")`,
  } as CSSProperties;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || thinking) return;
    onPlaySound?.('chip_click');
    setInputText('');
    onSubmitText(trimmed);
  };

  const lastFrogIndex = (() => {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (history[i]?.role === 'frog') return i;
    }
    return -1;
  })();

  return (
    <div
      className={`guided-bubble-anchor side-${side}`}
      data-interactive-ui="true"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={bubbleVars}
    >
      <div className="guided-bubble-box">
        <div className="bubble-header">
          <div className="bubble-persona">
            <PixelIcon
              ui={ui}
              name={thinking ? 'frog_avatar_think' : 'frog_avatar_happy'}
              scale={1}
            />
            <span className="bubble-persona-name">{personaName}</span>
          </div>

          <div className="bubble-header-right">
            <div className="bubble-mode-pills" role="tablist" aria-label="交互模式">
              <button
                type="button"
                role="tab"
                aria-selected={petMode !== 'typing' && mode === 'chat'}
                className={`mode-pill${petMode !== 'typing' && mode === 'chat' ? ' active' : ''}`}
                onClick={() => {
                  if (mode !== 'chat' || petMode === 'typing') {
                    onPlaySound?.('chip_click');
                    onChangeMode('chat');
                  }
                }}
              >
                闲聊
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={petMode !== 'typing' && mode === 'editorial'}
                className={`mode-pill${petMode !== 'typing' && mode === 'editorial' ? ' active' : ''}`}
                onClick={() => {
                  if (mode !== 'editorial' || petMode === 'typing') {
                    onPlaySound?.('chip_click');
                    onChangeMode('editorial');
                  }
                }}
              >
                编报{activeProgress ? '·' : ''}
              </button>
              {onToggleTypingMode && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={petMode === 'typing'}
                  className={`mode-pill mode-pill-typing${petMode === 'typing' ? ' active' : ''}`}
                  title={petMode === 'typing' ? '点击退出打字陪伴模式' : '切换为桌面打字桌宠模式'}
                  onClick={() => {
                    onPlaySound?.('chip_click');
                    onToggleTypingMode();
                  }}
                >
                  打字
                </button>
              )}
            </div>
            <button
              type="button"
              className="bubble-close-btn"
              aria-label="收起气泡"
              onClick={onClose}
            >
              ×
            </button>
          </div>
        </div>

        {mode === 'editorial' && activeProgress && (
          <div className="bubble-editorial-progress">
            <div className="bubble-editorial-progress-top">
              <span>编辑部工作中 · {Math.round(activeProgress.percent)}%</span>
              <span className="bubble-editorial-stage">{activeProgress.stage}</span>
            </div>
            <div className="bubble-editorial-bar">
              <span
                className="bubble-editorial-bar-fill"
                style={{ width: `${Math.max(8, Math.min(100, activeProgress.percent))}%` }}
              />
            </div>
            <div className="bubble-editorial-log">{activeProgress.message}</div>
          </div>
        )}

        <div
          ref={bodyRef}
          className="bubble-body bubble-feed"
          onClick={() => {
            if (!thinking && visibleChars < message.length) {
              setVisibleChars(message.length);
            }
          }}
        >
          {history.length > 0
            ? history.map((item, idx) => {
                const isLatestFrog = item.role === 'frog' && idx === lastFrogIndex && !thinking;
                const displayedText = isLatestFrog
                  ? item.text.slice(0, Math.min(item.text.length, visibleChars))
                  : item.text;

                return (
                  <div key={item.id} className={`bubble-turn turn-${item.role}`}>
                    {item.toolActivities && item.toolActivities.length > 0 && (
                      <div className="bubble-tool-tags">
                        {item.toolActivities.map((tag, tIdx) => (
                          <span key={`${item.id}-t-${tIdx}`} className="bubble-tool-tag">
                            ✦ {tag}
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="bubble-message">{displayedText}</p>
                  </div>
                );
              })
            : !thinking && <p className="bubble-message">{message.slice(0, visibleChars)}</p>}

          {thinking && (
            <div className="thinking-leaves" aria-label="青蛙思考中">
              <span className="leaf-bounce leaf-1">
                <PixelIcon ui={ui} name="thinking_leaf" scale={1} />
              </span>
              <span className="leaf-bounce leaf-2">
                <PixelIcon ui={ui} name="thinking_leaf" scale={1} />
              </span>
              <span className="leaf-bounce leaf-3">
                <PixelIcon ui={ui} name="thinking_leaf" scale={1} />
              </span>
            </div>
          )}
        </div>

        {!thinking && quickReplies.length > 0 && (
          <div className="chip-list">
            {quickReplies.map((reply) => (
              <button
                key={reply.id}
                type="button"
                className="stamp-chip"
                onClick={() => {
                  onPlaySound?.('chip_click');
                  onSelectQuickReply(reply);
                }}
              >
                {reply.icon && <PixelIcon ui={ui} name={reply.icon} scale={1} />}
                <span>{reply.label}</span>
              </button>
            ))}
          </div>
        )}

        <form className="bubble-input-row" onSubmit={handleSubmit}>
          <input
            ref={inputRef}
            type="text"
            className="bubble-input"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            placeholder={
              mode === 'chat'
                ? '跟小青蛙聊两句，或丢个链接、改改偏好…'
                : '一句话下达编报需求，如“AI Agent 青蛙画报 6 条”…'
            }
            maxLength={300}
            disabled={thinking}
          />
          <button
            type="submit"
            className="bubble-send-btn"
            aria-label="发送"
            disabled={thinking || inputText.trim().length === 0}
          >
            <PixelIcon ui={ui} name="send_plane" scale={1} />
          </button>
        </form>
      </div>

      <span
        aria-hidden="true"
        className={`bubble-tail tail-${tailDir}`}
        style={{
          width: `${tailCell}px`,
          height: `${tailCell}px`,
          backgroundImage: `url("${ui.tailsUrl}")`,
          backgroundSize: `${tailCell * 4}px ${tailCell}px`,
          backgroundPosition: `-${tailIndex * tailCell}px 0`,
          imageRendering: 'pixelated',
        }}
      />
    </div>
  );
}
