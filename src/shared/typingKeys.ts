import type { TypingTileDisplayMode } from './types';

/**
 * Hardware scancode -> physical hand + keycap label mapping (aligned with libuiohook / uiohook-napi).
 * Privacy contract:
 *  - Only single keycap labels are mapped in-memory for instant visual animation;
 *  - Never buffered into text, never persisted, never logged, never sent to worker/LLM.
 *  - Modifier keys are ignored completely.
 */
export interface MappedKeystroke {
  hand: 'L' | 'R';
  kind: 'key' | 'enter' | 'backspace' | 'space';
  label: string;
}

export const RANDOM_PRESS_LABELS = [
  'P',
  'A',
  'P',
  'E',
  'R',
  'B',
  'O',
  'Y',
  'F',
  'R',
  'O',
  'G',
  'Z',
  'I',
  'N',
  'E',
] as const;

export const DEMO_TYPING_SCRIPT: ReadonlyArray<MappedKeystroke> = [
  { hand: 'R', kind: 'key', label: 'P' },
  { hand: 'L', kind: 'key', label: 'A' },
  { hand: 'R', kind: 'key', label: 'P' },
  { hand: 'L', kind: 'key', label: 'E' },
  { hand: 'L', kind: 'key', label: 'R' },
  { hand: 'L', kind: 'key', label: 'B' },
  { hand: 'R', kind: 'key', label: 'O' },
  { hand: 'R', kind: 'key', label: 'Y' },
  { hand: 'R', kind: 'space', label: 'SPACE' },
  { hand: 'L', kind: 'key', label: 'F' },
  { hand: 'L', kind: 'key', label: 'R' },
  { hand: 'R', kind: 'key', label: 'O' },
  { hand: 'L', kind: 'key', label: 'G' },
  { hand: 'R', kind: 'enter', label: 'ENTER' },
];

// Standard libuiohook VC_* numeric keycodes (shared across macOS / Windows / Linux in uiohook-napi)
const UIOHOOK_KEY_MAP: Readonly<Record<number, MappedKeystroke>> = {
  // Number row
  2: { hand: 'L', kind: 'key', label: '1' },
  3: { hand: 'L', kind: 'key', label: '2' },
  4: { hand: 'L', kind: 'key', label: '3' },
  5: { hand: 'L', kind: 'key', label: '4' },
  6: { hand: 'L', kind: 'key', label: '5' },
  7: { hand: 'R', kind: 'key', label: '6' },
  8: { hand: 'R', kind: 'key', label: '7' },
  9: { hand: 'R', kind: 'key', label: '8' },
  10: { hand: 'R', kind: 'key', label: '9' },
  11: { hand: 'R', kind: 'key', label: '0' },
  12: { hand: 'R', kind: 'key', label: '-' },
  13: { hand: 'R', kind: 'key', label: '=' },
  14: { hand: 'R', kind: 'backspace', label: 'BACKSPACE' },
  // Top letter row
  16: { hand: 'L', kind: 'key', label: 'Q' },
  17: { hand: 'L', kind: 'key', label: 'W' },
  18: { hand: 'L', kind: 'key', label: 'E' },
  19: { hand: 'L', kind: 'key', label: 'R' },
  20: { hand: 'L', kind: 'key', label: 'T' },
  21: { hand: 'R', kind: 'key', label: 'Y' },
  22: { hand: 'R', kind: 'key', label: 'U' },
  23: { hand: 'R', kind: 'key', label: 'I' },
  24: { hand: 'R', kind: 'key', label: 'O' },
  25: { hand: 'R', kind: 'key', label: 'P' },
  26: { hand: 'R', kind: 'key', label: '[' },
  27: { hand: 'R', kind: 'key', label: ']' },
  28: { hand: 'R', kind: 'enter', label: 'ENTER' },
  // Home row
  30: { hand: 'L', kind: 'key', label: 'A' },
  31: { hand: 'L', kind: 'key', label: 'S' },
  32: { hand: 'L', kind: 'key', label: 'D' },
  33: { hand: 'L', kind: 'key', label: 'F' },
  34: { hand: 'L', kind: 'key', label: 'G' },
  35: { hand: 'R', kind: 'key', label: 'H' },
  36: { hand: 'R', kind: 'key', label: 'J' },
  37: { hand: 'R', kind: 'key', label: 'K' },
  38: { hand: 'R', kind: 'key', label: 'L' },
  39: { hand: 'R', kind: 'key', label: ';' },
  40: { hand: 'R', kind: 'key', label: "'" },
  // Bottom row
  44: { hand: 'L', kind: 'key', label: 'Z' },
  45: { hand: 'L', kind: 'key', label: 'X' },
  46: { hand: 'L', kind: 'key', label: 'C' },
  47: { hand: 'L', kind: 'key', label: 'V' },
  48: { hand: 'L', kind: 'key', label: 'B' },
  49: { hand: 'R', kind: 'key', label: 'N' },
  50: { hand: 'R', kind: 'key', label: 'M' },
  51: { hand: 'R', kind: 'key', label: ',' },
  52: { hand: 'R', kind: 'key', label: '.' },
  53: { hand: 'R', kind: 'key', label: '/' },
  // Space & Numpad Enter / Delete
  57: { hand: 'R', kind: 'space', label: 'SPACE' },
  3612: { hand: 'R', kind: 'enter', label: 'ENTER' },
  3667: { hand: 'R', kind: 'backspace', label: 'BACKSPACE' },
  // Arrow keys (right hand, no letter tile spam)
  57416: { hand: 'R', kind: 'key', label: '' },
  57419: { hand: 'R', kind: 'key', label: '' },
  57421: { hand: 'R', kind: 'key', label: '' },
  57424: { hand: 'R', kind: 'key', label: '' },
};

// Modifier & system keys to ignore silently (Ctrl / Shift / Alt / Meta / CapsLock / Esc / Tab)
const MODIFIER_KEYCODES = new Set<number>([29, 3613, 42, 54, 56, 3640, 3675, 3676, 58, 1, 15]);

export function mapUiohookKeycode(
  keycode: number,
  alternateSpaceHand: 'L' | 'R' = 'R',
): MappedKeystroke | null {
  if (MODIFIER_KEYCODES.has(keycode)) return null;
  const hit = UIOHOOK_KEY_MAP[keycode];
  if (!hit) return null;
  if (hit.kind === 'space') {
    return { ...hit, hand: alternateSpaceHand };
  }
  return hit;
}

export function applyTilePrivacyMode(
  mapped: MappedKeystroke,
  displayMode: TypingTileDisplayMode,
  rng: () => number = Math.random,
): string {
  if (displayMode === 'off') return '';
  if (displayMode === 'random') {
    if (mapped.kind === 'enter') return 'ENTER';
    if (mapped.kind === 'backspace') return 'BACKSPACE';
    if (mapped.kind === 'space') return 'SPACE';
    return RANDOM_PRESS_LABELS[
      Math.floor(rng() * RANDOM_PRESS_LABELS.length) % RANDOM_PRESS_LABELS.length
    ]!;
  }
  return mapped.label;
}

/**
 * Celebratory long-term cumulative keystroke milestones:
 * 100, 500, 1,000, 2,000, 5,000, then every 5,000 (10,000, 15,000...).
 */
export function isTypingMilestone(totalKeystrokes: number): boolean {
  if (totalKeystrokes <= 0) return false;
  if (
    totalKeystrokes === 100 ||
    totalKeystrokes === 500 ||
    totalKeystrokes === 1000 ||
    totalKeystrokes === 2000
  ) {
    return true;
  }
  return totalKeystrokes >= 5000 && totalKeystrokes % 5000 === 0;
}
