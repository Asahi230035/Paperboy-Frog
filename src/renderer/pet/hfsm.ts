import type { ClipDefinition, SpriteManifest } from './manifest';

export type PetActivity =
  | 'idle'
  | 'walk'
  | 'hop'
  | 'fishing'
  | 'nap'
  | 'read_paper'
  | 'search_peek'
  | 'react_click'
  | 'react_happy'
  | 'react_note'
  | 'react_confused'
  | 'drag_dangle'
  | 'hold_paper'
  | 'deliver_gift'
  | 'typing';

export interface TypingKeystrokeInput {
  hand: 'L' | 'R';
  kind: 'key' | 'enter' | 'backspace' | 'space';
  kpm: number;
}

export type AutonomousIdleActivity =
  'idle' | 'walk' | 'hop' | 'fishing' | 'nap' | 'read_paper' | 'search_peek' | 'react_confused';

export type FacingDirection = 'right' | 'left';

export interface HfsmTickResult {
  clipName: string;
  frameIndex: number;
  facing: FacingDirection;
  activity: PetActivity;
  /** Horizontal window movement delta in CSS pixels for walking/hopping */
  moveDeltaX: number;
  /** Vertical pixel hop lift (negative = up) rendered inside canvas without moving window */
  hopOffsetY: number;
  /** True on the exact tick a celebratory delivery clip begins */
  spawnDeliveryParticles: boolean;
}

export interface HfsmOptions {
  manifest: SpriteManifest;
  rng?: () => number;
  getHour?: () => number;
}

/**
 * Per-activity cooldowns prevent repetitive loops and keep the desktop frog calm & lifelike.
 */
const ACTIVITY_COOLDOWNS_MS: Record<Exclude<AutonomousIdleActivity, 'idle'>, number> = {
  walk: 14_000,
  hop: 18_000,
  fishing: 36_000,
  nap: 45_000,
  read_paper: 24_000,
  search_peek: 28_000,
  react_confused: 50_000,
};

const EXIT_CLIP_BY_ACTIVITY: Partial<Record<PetActivity, string>> = {
  fishing: 'fish_exit',
  nap: 'nap_exit',
  typing: 'type_exit',
};

const SEATED_TYPING_CLIPS = new Set<string>([
  'type_ready',
  'type_tap',
  'type_burst',
  'type_return',
  'type_doze',
]);

/**
 * Normalized 100-point time-of-day probability tables for autonomous idle activities.
 * Calm `idle` stays highest (30%-36%) so the desk pet never feels hyperactive or distracting.
 */
export function getTimeOfDayWeights(hour: number): Record<AutonomousIdleActivity, number> {
  // Late night (22:00 - 05:59): calm & sleepy
  if (hour >= 22 || hour < 6) {
    return {
      idle: 36,
      nap: 34,
      read_paper: 12,
      fishing: 7,
      search_peek: 5,
      walk: 3,
      hop: 2,
      react_confused: 1,
    };
  }
  // Morning (06:00 - 11:59): morning paper, gentle stroll & curious lookout
  if (hour >= 6 && hour < 12) {
    return {
      idle: 32,
      read_paper: 22,
      walk: 14,
      search_peek: 11,
      fishing: 9,
      hop: 6,
      nap: 4,
      react_confused: 2,
    };
  }
  // Afternoon & evening (12:00 - 21:59): relaxed desk theater with fishing & reading
  return {
    idle: 30,
    fishing: 20,
    read_paper: 15,
    nap: 12,
    search_peek: 10,
    walk: 7,
    hop: 4,
    react_confused: 2,
  };
}

/**
 * Hierarchical Probabilistic Finite State Machine (HFSM) driving 3-stage animations:
 *   enter -> loop (+ probabilistic microEvents) -> exit
 * Integrates v1.1.0 clips: react_happy, react_note, react_confused, and search_peek.
 */
export class FrogHFSM {
  private readonly manifest: SpriteManifest;
  private readonly rng: () => number;
  private readonly getHour: () => number;

  private activity: PetActivity = 'idle';
  private clipName = 'idle_breathe';
  private frameIndex = 0;
  private frameElapsedMs = 0;
  private clipElapsedMs = 0;
  private activityElapsedMs = 0;
  private targetActivityDurationMs = 5_500;
  private facing: FacingDirection = 'right';

  private nowMs = 0;
  private cooldownUntil = new Map<string, number>();
  private lastNonIdleActivity: AutonomousIdleActivity | null = null;
  private microEventCooldownMs = 0;

  private pendingHoldPaper = false;
  private exploringActive = false;
  private queuedActivityAfterExit: PetActivity | null = null;
  private pausedForDialogue = false;

  private typingMode = false;
  private typingHoldMs = 0;
  private typingReleaseMs = 0;
  private typingIdleMs = 0;
  private typingBurstKpm = 240;
  private typingDozeAfterMs = 90_000;

  constructor(options: HfsmOptions) {
    this.manifest = options.manifest;
    this.rng = options.rng ?? Math.random;
    this.getHour = options.getHour ?? (() => new Date().getHours());
  }

  getActivity(): PetActivity {
    return this.activity;
  }

  getClipName(): string {
    return this.clipName;
  }

  getFrameIndex(): number {
    return this.frameIndex;
  }

  getFacing(): FacingDirection {
    return this.facing;
  }

  hasPendingPaper(): boolean {
    return this.pendingHoldPaper;
  }

  isExploring(): boolean {
    return this.exploringActive;
  }

  isTypingMode(): boolean {
    return this.typingMode;
  }

  configureTyping(opts: { burstKpm?: number; dozeAfterSec?: number }): void {
    if (typeof opts.burstKpm === 'number' && Number.isFinite(opts.burstKpm)) {
      this.typingBurstKpm = Math.max(120, Math.min(600, opts.burstKpm));
    }
    if (typeof opts.dozeAfterSec === 'number' && Number.isFinite(opts.dozeAfterSec)) {
      this.typingDozeAfterMs = Math.max(20, Math.min(600, opts.dozeAfterSec)) * 1000;
    }
  }

  /**
   * Switches between regular autonomous companion theater and typing-companion mode.
   * Plays `type_enter` on entry (after any active fishing/nap exit) and `type_exit` on exit.
   */
  setTypingMode(active: boolean): void {
    if (this.typingMode === active) return;
    this.typingMode = active;
    this.typingHoldMs = 0;
    this.typingReleaseMs = 0;
    this.typingIdleMs = 0;

    if (active) {
      if (this.activity === 'drag_dangle' || this.activity === 'deliver_gift') {
        return;
      }
      this.transitionTo('typing');
      return;
    }

    const returnTarget: PetActivity = this.pendingHoldPaper
      ? 'hold_paper'
      : this.exploringActive && this.manifest.clips.search_peek
        ? 'search_peek'
        : 'idle';

    if (this.activity === 'typing') {
      if (
        (SEATED_TYPING_CLIPS.has(this.clipName) ||
          (this.clipName === 'type_enter' && this.frameIndex >= 2)) &&
        this.manifest.clips.type_exit
      ) {
        this.queuedActivityAfterExit = returnTarget;
        this.setClip('type_exit');
      } else {
        this.queuedActivityAfterExit = null;
        this.enterActivityImmediate(returnTarget);
      }
      return;
    }

    if (this.queuedActivityAfterExit === 'typing') {
      this.queuedActivityAfterExit = returnTarget;
    }
  }

  /**
   * Input-driven keystroke handler while seated at the mini vintage typewriter.
   */
  onKeystroke(input: TypingKeystrokeInput): void {
    if (!this.typingMode || this.activity !== 'typing') return;
    if (this.clipName === 'type_enter' || this.clipName === 'type_exit') return;

    this.typingIdleMs = 0;
    this.typingReleaseMs = 0;

    if (input.kind === 'enter' && this.manifest.clips.type_return) {
      this.typingHoldMs = 0;
      this.setClip('type_return');
      return;
    }

    if (this.clipName === 'type_return' && this.frameIndex < 2) {
      return;
    }

    if (input.kpm >= this.typingBurstKpm && this.manifest.clips.type_burst) {
      this.typingHoldMs = 280;
      if (this.clipName !== 'type_burst') {
        this.setClip('type_burst');
      }
      return;
    }

    if (this.manifest.clips.type_tap) {
      this.clipName = 'type_tap';
      this.frameIndex = input.kind === 'space' ? 3 : input.hand === 'L' ? 1 : 2;
      this.frameElapsedMs = 0;
      this.clipElapsedMs = 0;
      this.typingHoldMs = 135;
    }
  }

  setPausedForDialogue(paused: boolean): void {
    this.pausedForDialogue = paused;
    if (paused && (this.activity === 'walk' || this.activity === 'hop')) {
      this.enterActivityImmediate('idle');
    }
  }

  reverseFacing(): void {
    this.facing = this.facing === 'right' ? 'left' : 'right';
  }

  /**
   * Switches frog into dedicated `search_peek` lookout mode while a background exploration task runs.
   */
  setExploring(active: boolean): void {
    this.exploringActive = active;
    if (active) {
      if (
        this.typingMode ||
        this.activity === 'typing' ||
        this.activity === 'drag_dangle' ||
        this.activity === 'deliver_gift' ||
        this.activity === 'hold_paper' ||
        this.activity === 'search_peek'
      ) {
        return;
      }
      if (this.manifest.clips.search_peek) {
        this.transitionTo('search_peek');
      }
    } else if (this.activity === 'search_peek' && !this.pendingHoldPaper) {
      this.enterActivityImmediate('idle');
    }
  }

  /**
   * Notifies the frog that an edition is ready to claim.
   * While in typing mode, keeps typing uninterrupted (badge floats overhead until user clicks to claim).
   * Otherwise gracefully plays exit animation if currently fishing or napping before holding the paper.
   */
  setPendingPaper(ready: boolean): void {
    this.pendingHoldPaper = ready;
    if (ready) {
      this.exploringActive = false;
      if (
        this.typingMode ||
        this.activity === 'typing' ||
        this.activity === 'drag_dangle' ||
        this.activity === 'deliver_gift' ||
        this.activity === 'hold_paper'
      ) {
        return;
      }
      this.transitionTo('hold_paper');
    } else if (this.activity === 'hold_paper') {
      this.enterActivityImmediate('idle');
    }
  }

  private getReturnActivityAfterReaction(): PetActivity | null {
    if (this.typingMode) return 'typing';
    if (this.pendingHoldPaper) return 'hold_paper';
    if (this.exploringActive && this.manifest.clips.search_peek) return 'search_peek';
    return null;
  }

  triggerClickReaction(): void {
    if (this.activity === 'drag_dangle' || this.activity === 'deliver_gift') return;
    if (this.pendingHoldPaper) {
      this.triggerDeliverGift();
      return;
    }
    if (this.activity === 'typing') {
      return;
    }
    this.queuedActivityAfterExit = this.getReturnActivityAfterReaction();
    this.enterActivityImmediate('react_click');
  }

  triggerHappyHop(): void {
    if (this.activity === 'drag_dangle' || this.activity === 'deliver_gift') return;
    if (this.activity === 'typing') return;
    this.queuedActivityAfterExit = this.getReturnActivityAfterReaction();
    if (this.manifest.clips.react_happy) {
      this.enterActivityImmediate('react_happy');
    } else {
      this.enterActivityImmediate('hop');
    }
  }

  triggerTakeNote(): void {
    if (this.activity === 'drag_dangle' || this.activity === 'deliver_gift') return;
    if (this.activity === 'typing') return;
    this.queuedActivityAfterExit = this.getReturnActivityAfterReaction();
    if (this.manifest.clips.react_note) {
      this.enterActivityImmediate('react_note');
    } else {
      this.enterActivityImmediate('react_click');
    }
  }

  triggerConfused(): void {
    if (this.activity === 'drag_dangle' || this.activity === 'deliver_gift') return;
    if (this.activity === 'typing') return;
    this.queuedActivityAfterExit = this.getReturnActivityAfterReaction();
    if (this.manifest.clips.react_confused) {
      this.enterActivityImmediate('react_confused');
    } else {
      this.enterActivityImmediate('react_click');
    }
  }

  triggerSearchPeek(): void {
    if (this.activity === 'drag_dangle' || this.activity === 'deliver_gift') return;
    if (this.activity === 'typing') return;
    if (this.manifest.clips.search_peek) {
      this.enterActivityImmediate('search_peek');
    }
  }

  triggerDeliverGift(): void {
    this.pendingHoldPaper = false;
    this.exploringActive = false;
    if (this.activity === 'typing' && this.clipName === 'type_exit') {
      // Already packing up the typewriter — queue delivery cleanly instead of aborting mid-transition
      this.typingMode = false;
      this.queuedActivityAfterExit = 'deliver_gift';
      return;
    }
    if (
      this.activity === 'typing' &&
      SEATED_TYPING_CLIPS.has(this.clipName) &&
      this.manifest.clips.type_exit
    ) {
      this.typingMode = false;
      this.queuedActivityAfterExit = 'deliver_gift';
      this.setClip('type_exit');
      return;
    }
    this.typingMode = false;
    this.queuedActivityAfterExit = null;
    this.enterActivityImmediate('deliver_gift');
  }

  startDrag(): void {
    this.queuedActivityAfterExit = null;
    this.enterActivityImmediate('drag_dangle');
  }

  endDrag(): void {
    if (this.activity !== 'drag_dangle') return;
    if (this.typingMode) {
      this.enterTypingReadyDirect();
    } else if (this.pendingHoldPaper) {
      this.enterActivityImmediate('hold_paper');
    } else if (this.exploringActive && this.manifest.clips.search_peek) {
      this.enterActivityImmediate('search_peek');
    } else {
      this.enterActivityImmediate('idle');
    }
  }

  private enterTypingReadyDirect(): void {
    this.activity = 'typing';
    this.activityElapsedMs = 0;
    this.facing = 'right';
    this.typingHoldMs = 0;
    this.typingReleaseMs = 0;
    this.typingIdleMs = 0;
    this.targetActivityDurationMs = Number.POSITIVE_INFINITY;
    this.setClip(this.manifest.clips.type_ready ? 'type_ready' : 'idle_breathe');
  }

  /**
   * Transitions to targetActivity; if the current activity has an exit clip and is in its loop stage,
   * plays the exit clip first for seamless theater continuity.
   */
  transitionTo(targetActivity: PetActivity): void {
    const exitClip = EXIT_CLIP_BY_ACTIVITY[this.activity];
    const inMainLoop =
      (this.activity === 'fishing' && this.clipName === 'fish_loop') ||
      (this.activity === 'nap' && this.clipName === 'nap_loop') ||
      (this.activity === 'typing' && SEATED_TYPING_CLIPS.has(this.clipName));

    if (exitClip && inMainLoop && this.manifest.clips[exitClip]) {
      this.queuedActivityAfterExit = targetActivity;
      this.setClip(exitClip);
      return;
    }

    this.enterActivityImmediate(targetActivity);
  }

  tick(dtMs: number): HfsmTickResult {
    const clampedDt = Math.max(0, Math.min(dtMs, 250));
    this.nowMs += clampedDt;
    this.frameElapsedMs += clampedDt;
    this.clipElapsedMs += clampedDt;
    this.activityElapsedMs += clampedDt;
    if (this.microEventCooldownMs > 0) {
      this.microEventCooldownMs = Math.max(0, this.microEventCooldownMs - clampedDt);
    }

    const clip = this.getCurrentClip();
    const frameDurationMs = 1000 / clip.fps;
    let spawnDeliveryParticles = false;

    if (this.activity === 'typing' && this.clipName === 'type_tap') {
      // Input-driven frame hold & lift release (do not auto-cycle frames by fps)
      if (this.typingHoldMs > 0) {
        this.typingHoldMs = Math.max(0, this.typingHoldMs - clampedDt);
        if (this.typingHoldMs === 0) {
          this.frameIndex = 0;
          this.typingReleaseMs = 85;
        }
      } else if (this.typingReleaseMs > 0) {
        this.typingReleaseMs = Math.max(0, this.typingReleaseMs - clampedDt);
        if (this.typingReleaseMs === 0) {
          this.setClip(this.manifest.clips.type_ready ? 'type_ready' : 'idle_breathe');
        }
      }
    } else {
      while (this.frameElapsedMs >= frameDurationMs) {
        this.frameElapsedMs -= frameDurationMs;
        const nextFrame = this.frameIndex + 1;

        if (nextFrame < clip.frames) {
          this.frameIndex = nextFrame;
        } else if (clip.loop) {
          this.frameIndex = 0;
          this.onLoopCycleComplete(clip);
        } else {
          this.onNonLoopClipComplete(clip);
          break;
        }
      }

      if (this.activity === 'typing') {
        if (this.clipName === 'type_burst') {
          this.typingHoldMs = Math.max(0, this.typingHoldMs - clampedDt);
          if (this.typingHoldMs === 0 && this.manifest.clips.type_ready) {
            this.setClip('type_ready');
          }
        } else if (this.clipName === 'type_ready') {
          this.typingIdleMs += clampedDt;
          if (this.typingIdleMs >= this.typingDozeAfterMs && this.manifest.clips.type_doze) {
            this.setClip('type_doze');
          }
        }
      }
    }

    if (this.activity === 'deliver_gift' && this.clipElapsedMs <= clampedDt + 1) {
      spawnDeliveryParticles = true;
    }

    const moveDeltaX = this.computeMoveDeltaX(clampedDt);
    const hopOffsetY = this.computeHopOffsetY();

    return {
      clipName: this.clipName,
      frameIndex: this.frameIndex,
      facing: this.facing,
      activity: this.activity,
      moveDeltaX,
      hopOffsetY,
      spawnDeliveryParticles,
    };
  }

  private getCurrentClip(): ClipDefinition {
    return (
      this.manifest.clips[this.clipName] ??
      this.manifest.clips.idle_breathe ?? {
        sheet: 'core',
        row: 0,
        frames: 6,
        fps: 3,
        loop: true,
      }
    );
  }

  private onLoopCycleComplete(clip: ClipDefinition): void {
    if (
      this.activity === 'drag_dangle' ||
      this.activity === 'hold_paper' ||
      this.activity === 'typing'
    ) {
      return;
    }

    // Stay in search_peek continuously while an active exploration task is running
    if (this.activity === 'search_peek' && this.exploringActive) {
      return;
    }

    // Check micro-events inside loop stages (e.g., fish_catch during fish_loop)
    if (
      clip.microEvents &&
      clip.microEvents.length > 0 &&
      this.microEventCooldownMs <= 0 &&
      this.clipElapsedMs >= 3_500
    ) {
      if (this.rng() < 0.34) {
        const chosen = clip.microEvents[Math.floor(this.rng() * clip.microEvents.length)];
        if (chosen && this.manifest.clips[chosen]) {
          this.microEventCooldownMs = 6_000;
          this.setClip(chosen);
          return;
        }
      }
    }

    if (this.pausedForDialogue) {
      return;
    }

    const minDuration = clip.minDurationMs ?? 0;
    const minRequired = Math.max(minDuration, this.targetActivityDurationMs);
    if (this.activityElapsedMs < minRequired) {
      return;
    }

    // Time to conclude current activity
    if (this.pendingHoldPaper) {
      this.transitionTo('hold_paper');
      return;
    }

    const exitClip = EXIT_CLIP_BY_ACTIVITY[this.activity];
    if (exitClip && this.clipName !== exitClip && this.manifest.clips[exitClip]) {
      this.markCooldown(this.activity);
      this.queuedActivityAfterExit = 'idle';
      this.setClip(exitClip);
      return;
    }

    this.markCooldown(this.activity);
    const nextActivity = this.pickNextAutonomousActivity();
    this.enterActivityImmediate(nextActivity);
  }

  private onNonLoopClipComplete(clip: ClipDefinition): void {
    // Finished an exit clip and have a queued target?
    if (
      (this.clipName === 'fish_exit' ||
        this.clipName === 'nap_exit' ||
        this.clipName === 'type_exit') &&
      this.queuedActivityAfterExit
    ) {
      const next = this.queuedActivityAfterExit;
      this.queuedActivityAfterExit = null;
      this.enterActivityImmediate(next);
      return;
    }

    // Finished an interaction / reaction clip with queued return target?
    const isReaction =
      this.activity === 'hop' ||
      this.activity === 'react_click' ||
      this.activity === 'react_happy' ||
      this.activity === 'react_note' ||
      this.activity === 'react_confused';

    if (isReaction) {
      if (this.activity === 'react_confused') {
        this.markCooldown('react_confused');
      }
      if (this.queuedActivityAfterExit) {
        const next = this.queuedActivityAfterExit;
        this.queuedActivityAfterExit = null;
        this.enterActivityImmediate(next);
        return;
      }
    }

    if (this.activity === 'deliver_gift') {
      this.enterActivityImmediate(this.typingMode ? 'typing' : 'idle');
      return;
    }

    // Follow manifest's `next` link (e.g. fish_enter -> fish_loop, fish_catch -> fish_loop)
    if (clip.next && this.manifest.clips[clip.next]) {
      if (clip.next === 'idle_breathe') {
        this.enterActivityImmediate(
          this.pendingHoldPaper
            ? 'hold_paper'
            : this.exploringActive && this.manifest.clips.search_peek
              ? 'search_peek'
              : 'idle',
        );
      } else {
        this.setClip(clip.next);
      }
      return;
    }

    this.enterActivityImmediate(this.pendingHoldPaper ? 'hold_paper' : 'idle');
  }

  private enterActivityImmediate(next: PetActivity): void {
    this.activity = next;
    this.activityElapsedMs = 0;

    if (
      next === 'walk' ||
      next === 'hop' ||
      next === 'fishing' ||
      next === 'nap' ||
      next === 'read_paper' ||
      next === 'search_peek' ||
      next === 'react_confused'
    ) {
      this.lastNonIdleActivity = next;
    }

    switch (next) {
      case 'idle':
        this.targetActivityDurationMs = 5_000 + Math.floor(this.rng() * 5_500);
        this.setClip('idle_breathe');
        break;
      case 'walk':
        this.facing = this.rng() < 0.5 ? 'left' : 'right';
        this.targetActivityDurationMs = 2_400 + Math.floor(this.rng() * 2_800);
        this.setClip('walk_right');
        break;
      case 'hop':
        this.targetActivityDurationMs = 600;
        this.setClip('hop_right');
        break;
      case 'fishing':
        this.targetActivityDurationMs = 13_000 + Math.floor(this.rng() * 9_000);
        this.microEventCooldownMs = 3_000;
        this.setClip('fish_enter');
        break;
      case 'nap':
        this.targetActivityDurationMs = 15_000 + Math.floor(this.rng() * 10_000);
        this.setClip('nap_enter');
        break;
      case 'read_paper':
        this.targetActivityDurationMs = 10_500 + Math.floor(this.rng() * 6_500);
        this.setClip('read_paper');
        break;
      case 'search_peek':
        this.targetActivityDurationMs = this.exploringActive
          ? Number.POSITIVE_INFINITY
          : 8_500 + Math.floor(this.rng() * 4_500);
        this.setClip(this.manifest.clips.search_peek ? 'search_peek' : 'idle_breathe');
        break;
      case 'react_click':
        this.targetActivityDurationMs = 700;
        this.setClip('react_click');
        break;
      case 'react_happy':
        this.targetActivityDurationMs = 800;
        this.setClip(this.manifest.clips.react_happy ? 'react_happy' : 'hop_right');
        break;
      case 'react_note':
        this.targetActivityDurationMs = 900;
        this.setClip(this.manifest.clips.react_note ? 'react_note' : 'react_click');
        break;
      case 'react_confused':
        this.targetActivityDurationMs = 1_100;
        this.setClip(this.manifest.clips.react_confused ? 'react_confused' : 'react_click');
        break;
      case 'drag_dangle':
        this.targetActivityDurationMs = Number.POSITIVE_INFINITY;
        this.setClip('drag_dangle');
        break;
      case 'hold_paper':
        this.targetActivityDurationMs = Number.POSITIVE_INFINITY;
        this.setClip('hold_paper');
        break;
      case 'deliver_gift':
        this.targetActivityDurationMs = 1_400;
        this.setClip('deliver_gift');
        break;
      case 'typing':
        this.facing = 'right';
        this.typingHoldMs = 0;
        this.typingReleaseMs = 0;
        this.typingIdleMs = 0;
        this.targetActivityDurationMs = Number.POSITIVE_INFINITY;
        this.setClip(
          this.manifest.clips.type_enter
            ? 'type_enter'
            : this.manifest.clips.type_ready
              ? 'type_ready'
              : 'idle_breathe',
        );
        break;
    }
  }

  private setClip(name: string): void {
    this.clipName = name;
    this.frameIndex = 0;
    this.frameElapsedMs = 0;
    this.clipElapsedMs = 0;
  }

  private markCooldown(activity: PetActivity): void {
    if (
      activity === 'walk' ||
      activity === 'hop' ||
      activity === 'fishing' ||
      activity === 'nap' ||
      activity === 'read_paper' ||
      activity === 'search_peek' ||
      activity === 'react_confused'
    ) {
      this.cooldownUntil.set(activity, this.nowMs + ACTIVITY_COOLDOWNS_MS[activity]);
    }
  }

  private hasClipForAutonomous(activity: AutonomousIdleActivity): boolean {
    if (activity === 'search_peek') return Boolean(this.manifest.clips.search_peek);
    if (activity === 'react_confused') return Boolean(this.manifest.clips.react_confused);
    return true;
  }

  private pickNextAutonomousActivity(): PetActivity {
    // Always return to brief idle between two active skits so transitions breathe naturally
    if (this.activity !== 'idle') {
      return 'idle';
    }

    const weights = getTimeOfDayWeights(this.getHour());
    const candidates: Array<{ activity: AutonomousIdleActivity; weight: number }> = [];

    for (const [key, baseWeight] of Object.entries(weights) as Array<
      [AutonomousIdleActivity, number]
    >) {
      if (!this.hasClipForAutonomous(key)) continue;
      if (key !== 'idle') {
        const blockedUntil = this.cooldownUntil.get(key) ?? 0;
        if (this.nowMs < blockedUntil) continue;
        // Avoid triggering the exact same non-idle skit twice in a row
        if (this.lastNonIdleActivity === key) continue;
      }
      candidates.push({ activity: key, weight: baseWeight });
    }

    if (candidates.length === 0) return 'idle';
    const total = candidates.reduce((acc, item) => acc + item.weight, 0);
    let roll = this.rng() * total;
    for (const item of candidates) {
      roll -= item.weight;
      if (roll <= 0) return item.activity;
    }
    return candidates[candidates.length - 1]?.activity ?? 'idle';
  }

  private computeMoveDeltaX(dtMs: number): number {
    const dir = this.facing === 'right' ? 1 : -1;
    if (this.clipName === 'walk_right') {
      // Gentle stroll: ~34 px/sec
      return (dir * (34 * dtMs)) / 1000;
    }
    if (this.clipName === 'hop_right') {
      return (dir * (58 * dtMs)) / 1000;
    }
    return 0;
  }

  private computeHopOffsetY(): number {
    if (this.clipName !== 'hop_right') return 0;
    // Discrete pixel-stepped hop curve aligned to 2x scale
    const heights = [0, -10, -14, -4];
    return heights[this.frameIndex % heights.length] ?? 0;
  }
}
