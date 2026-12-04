import { useState } from 'react';

export type CounterDisplayMode = 'total' | 'today' | 'points' | 'kpm';

export interface TypingCounterPillProps {
  totalKeystrokes: number;
  todayKeystrokes: number;
  spendableKeystrokes: number;
  stampChargeProgress: number;
  stampChargeTarget: number;
  pendingStampParcels: number;
  demoCount: number;
  liveKpm: number;
  isDemo: boolean;
  pulseSeq: number;
}

/**
 * Compact retro mechanical pixel counter tucked beneath the mini vintage typewriter.
 * Defaults to the durable non-decreasing cumulative count (`累计`);
 * left-click cycles: 累计 -> 今日 -> 可用点数 (抽装扮) -> 手速.
 */
export function TypingCounterPill({
  totalKeystrokes,
  todayKeystrokes,
  spendableKeystrokes,
  stampChargeProgress,
  stampChargeTarget,
  pendingStampParcels,
  demoCount,
  liveKpm,
  isDemo,
  pulseSeq,
}: TypingCounterPillProps) {
  const [view, setView] = useState<CounterDisplayMode>('total');

  const cycleView = () => {
    setView((prev) =>
      prev === 'total'
        ? 'today'
        : prev === 'today'
          ? 'points'
          : prev === 'points'
            ? 'kpm'
            : 'total',
    );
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
  } else if (view === 'points') {
    label = '可用点数';
    valueText = spendableKeystrokes.toLocaleString('en-US');
  } else if (view === 'kpm') {
    label = '手速';
    valueText = `${Math.round(liveKpm)} KPM`;
  } else if (isDemo && totalKeystrokes === 0 && demoCount > 0) {
    label = '演示';
    valueText = demoCount.toLocaleString('en-US');
  }

  const hasParcelAlert = pendingStampParcels > 0;
  const tooltip = isDemo
    ? '长期打字计数器（当前为演示模式，不计入永久累计与可用点数）· 左键切换 累计/演示/可用点数/手速'
    : `永久累计 ${totalKeystrokes.toLocaleString('en-US')}（只增不减 · 邮票进度 ${stampChargeProgress}/${stampChargeTarget}）｜可用点数 ${spendableKeystrokes.toLocaleString('en-US')}（抽装扮）${hasParcelAlert ? `｜待拆邮票包 ×${pendingStampParcels}` : ''} · 左键切换视图`;

  return (
    <button
      type="button"
      className={`typing-counter-pill${isDemo ? ' is-demo' : ''}${hasParcelAlert ? ' has-parcel' : ''}`}
      data-interactive-ui="true"
      title={tooltip}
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
