import type { CSSProperties } from 'react';
import type { LoadedUiAssets } from './uiAssets';

export interface MiniToastBubbleProps {
  ui: LoadedUiAssets;
  text: string;
}

export function MiniToastBubble({ ui, text }: MiniToastBubbleProps) {
  const style = {
    '--bubble-mini-9slice': `url("${ui.bubbleMiniUrl}")`,
  } as CSSProperties;

  return (
    <div className="mini-toast-bubble" data-interactive-ui="true" style={style}>
      <span>{text}</span>
    </div>
  );
}
