import { useState } from 'react';

export type CounterDisplayMode = 'total' | 'today' | 'kpm';

export interface TypingCounterPillProps {
  totalKeystrokes: number;
  todayKeystrokes: number;
  demoCount: number;
  liveKpm: number;
  isDemo: boolean;
  pulseSeq: number;
}

/**
 * Compact retro mechanical pixel counter tucked beneath the mini vintage typewriter.
 * Defaults to the durable long-term cumulative count (`累计`); left-click cycles 累计 -> 今日 -> 手速.
 */
export function TypingCounterPill({
  totalKeystrokes,
  todayKeystrokes,
  demoCount,
  liveKpm,
  isDemo,
  pulseSeq,
}: TypingCounterPillProps) {
  const [view, setView] = useState<CounterDisplayMode>('total');

  const cycleView = () => {
    setView((prev) => (prev === 'total' ? 'today' : prev === 'today' ? 'kpm' : 'total'));
  };

  let label = '累计';
  let valueText = totalKeystrokes.toLocaleString('en-US');

  if (view === 'today') {
    if (isDemo) {
      label = '演示';
      valueText = demoCount.toLocaleString('en-US');
    } else {
      label = '今日';
      valueText = todayKeystrokes.toLocaleString('en-US');
    }
  } else if (view === 'kpm') {
    label = '手速';
    valueText = `${Math.round(liveKpm)} KPM`;
  } else if (isDemo && totalKeystrokes === 0 && demoCount > 0) {
    label = '演示';
    valueText = demoCount.toLocaleString('en-US');
  }

  return (
    <button
      type="button"
      className={`typing-counter-pill${isDemo ? ' is-demo' : ''}`}
      data-interactive-ui="true"
      title={
        isDemo
          ? '长期打字计数器（当前为演示模式，不计入永久累计）· 左键切换 累计/演示/手速'
          : '长期打字计数器（自动永久保存）· 左键切换 累计/今日/手速'
      }
      onClick={(e) => {
        e.stopPropagation();
        cycleView();
      }}
    >
      <span
        key={pulseSeq}
        className={`typing-counter-dot${pulseSeq > 0 ? ' flash' : ''}`}
        aria-hidden="true"
      />
      <span className="typing-counter-label">{label}</span>
      <span key={`v-${pulseSeq}`} className={`typing-counter-val${pulseSeq > 0 ? ' tick' : ''}`}>
        {valueText}
      </span>
    </button>
  );
}
