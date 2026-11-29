import { shell, systemPreferences } from 'electron';
import { applyTilePrivacyMode, DEMO_TYPING_SCRIPT, mapUiohookKeycode } from '@shared/typingKeys';
import type {
  PetMode,
  PetTypingKeyEvent,
  TypingMonitorStatus,
  TypingTileDisplayMode,
} from '@shared/types';

interface UiohookModuleLike {
  uIOhook: {
    on(event: 'keydown', listener: (e: { keycode: number }) => void): void;
    off?(event: 'keydown', listener: (e: { keycode: number }) => void): void;
    removeListener?(event: 'keydown', listener: (e: { keycode: number }) => void): void;
    start(): void;
    stop(): void;
  };
}

export interface TypingMonitorOptions {
  getTileDisplayMode: () => TypingTileDisplayMode;
  onKeystroke: (event: PetTypingKeyEvent) => void;
  onStatusChanged: (status: TypingMonitorStatus) => void;
}

/**
 * Manages global keyboard observation ONLY while the pet is in `typing` mode.
 * Automatically degrades to a gentle Rhythm Demo mode if macOS Accessibility permission
 * has not been granted or if `uiohook-napi` is unavailable.
 */
export class TypingMonitor {
  private readonly options: TypingMonitorOptions;
  private mode: PetMode = 'companion';
  private hookModule: UiohookModuleLike | null = null;
  private hookLoadAttempted = false;
  private hookRunning = false;
  private keydownHandler: ((e: { keycode: number }) => void) | null = null;

  private demoTimer: ReturnType<typeof setTimeout> | null = null;
  private demoIndex = 0;
  private permissionPollTimer: ReturnType<typeof setInterval> | null = null;

  private recentKeyTimestamps: number[] = [];
  private nextSpaceHand: 'L' | 'R' = 'L';

  constructor(options: TypingMonitorOptions) {
    this.options = options;
  }

  getMode(): PetMode {
    return this.mode;
  }

  private checkAccessibilityPermission(prompt = false): boolean {
    if (process.platform !== 'darwin') {
      return true;
    }
    try {
      return systemPreferences.isTrustedAccessibilityClient(prompt);
    } catch {
      return false;
    }
  }

  private async ensureHookLoaded(): Promise<UiohookModuleLike | null> {
    if (this.hookLoadAttempted) {
      return this.hookModule;
    }
    this.hookLoadAttempted = true;
    try {
      // Dynamic import so builds & tests still work cleanly even if native addon is absent
      const modName = 'uiohook-napi';
      const loaded = (await import(/* @vite-ignore */ modName)) as unknown as UiohookModuleLike;
      if (loaded?.uIOhook && typeof loaded.uIOhook.start === 'function') {
        this.hookModule = loaded;
      }
    } catch (err) {
      console.warn(
        '[typingMonitor] uiohook-napi unavailable, falling back to rhythm demo mode:',
        err instanceof Error ? err.message : String(err),
      );
      this.hookModule = null;
    }
    return this.hookModule;
  }

  getStatus(): TypingMonitorStatus {
    const permissionGranted = this.checkAccessibilityPermission(false);
    const hookAvailable = this.hookLoadAttempted ? this.hookModule !== null : true;
    const source: TypingMonitorStatus['source'] =
      this.mode === 'companion' ? 'inactive' : this.hookRunning ? 'global' : 'demo';
    return {
      mode: this.mode,
      source,
      permissionGranted,
      hookAvailable,
      needsAccessibilityPrompt: process.platform === 'darwin' && !permissionGranted,
    };
  }

  async setMode(nextMode: PetMode, promptAccessibility = false): Promise<TypingMonitorStatus> {
    this.mode = nextMode;
    this.stopHook();
    this.stopDemo();
    this.stopPermissionPoll();
    this.recentKeyTimestamps = [];

    if (nextMode === 'typing') {
      const granted = this.checkAccessibilityPermission(promptAccessibility);
      const hook = await this.ensureHookLoaded();
      // Guard against rapid mode switch while async hook import was in flight
      if (this.mode !== 'typing') {
        return this.getStatus();
      }

      if (granted && hook) {
        this.startHook(hook);
      } else {
        this.startDemo();
        if (process.platform === 'darwin' && !granted && hook) {
          this.startPermissionPoll();
        }
      }
    }

    const status = this.getStatus();
    this.options.onStatusChanged(status);
    return status;
  }

  async openAccessibilitySettings(): Promise<{ opened: boolean }> {
    if (process.platform === 'darwin') {
      try {
        await shell.openExternal(
          'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility',
        );
        return { opened: true };
      } catch {
        return { opened: false };
      }
    }
    return { opened: false };
  }

  dispose(): void {
    this.mode = 'companion';
    this.stopHook();
    this.stopDemo();
    this.stopPermissionPoll();
  }

  private computeKpm(nowMs: number): number {
    const windowMs = 4000;
    this.recentKeyTimestamps.push(nowMs);
    while (this.recentKeyTimestamps.length > 0 && nowMs - this.recentKeyTimestamps[0]! > windowMs) {
      this.recentKeyTimestamps.shift();
    }
    if (this.recentKeyTimestamps.length <= 1) return 60;
    const spanMs = Math.max(800, nowMs - this.recentKeyTimestamps[0]!);
    return Math.round((this.recentKeyTimestamps.length / spanMs) * 60_000);
  }

  private startHook(mod: UiohookModuleLike): void {
    if (this.hookRunning) return;
    const handler = (event: { keycode: number }) => {
      if (this.mode !== 'typing') return;
      const mapped = mapUiohookKeycode(event.keycode, this.nextSpaceHand);
      if (!mapped) return;
      if (mapped.kind === 'space') {
        this.nextSpaceHand = this.nextSpaceHand === 'L' ? 'R' : 'L';
      }
      const kpm = this.computeKpm(Date.now());
      const label = applyTilePrivacyMode(mapped, this.options.getTileDisplayMode());
      this.options.onKeystroke({
        hand: mapped.hand,
        kind: mapped.kind,
        label,
        kpm,
        demo: false,
      });
    };

    try {
      this.keydownHandler = handler;
      mod.uIOhook.on('keydown', handler);
      mod.uIOhook.start();
      this.hookRunning = true;
    } catch (err) {
      console.error('[typingMonitor] Failed to start global keyboard hook:', err);
      this.keydownHandler = null;
      this.hookRunning = false;
      this.startDemo();
    }
  }

  private stopHook(): void {
    if (!this.hookRunning || !this.hookModule) return;
    try {
      if (this.keydownHandler) {
        if (typeof this.hookModule.uIOhook.off === 'function') {
          this.hookModule.uIOhook.off('keydown', this.keydownHandler);
        } else if (typeof this.hookModule.uIOhook.removeListener === 'function') {
          this.hookModule.uIOhook.removeListener('keydown', this.keydownHandler);
        }
      }
      this.hookModule.uIOhook.stop();
    } catch {
      // ignore teardown errors
    } finally {
      this.keydownHandler = null;
      this.hookRunning = false;
    }
  }

  private startDemo(): void {
    if (this.demoTimer) return;
    const scheduleNext = (delayMs: number) => {
      this.demoTimer = setTimeout(() => {
        if (this.mode !== 'typing' || this.hookRunning) return;
        const step = DEMO_TYPING_SCRIPT[this.demoIndex % DEMO_TYPING_SCRIPT.length]!;
        this.demoIndex += 1;
        const kpm = this.computeKpm(Date.now());
        const label = applyTilePrivacyMode(step, this.options.getTileDisplayMode());
        this.options.onKeystroke({
          hand: step.hand,
          kind: step.kind,
          label,
          kpm,
          demo: true,
        });
        const nextDelay =
          step.kind === 'enter'
            ? 1450
            : step.kind === 'space'
              ? 360
              : 170 + Math.floor(Math.random() * 110);
        scheduleNext(nextDelay);
      }, delayMs);
    };
    // Wait until type_enter (1.2s) finishes before starting demo strokes
    scheduleNext(1500);
  }

  private stopDemo(): void {
    if (this.demoTimer) {
      clearTimeout(this.demoTimer);
      this.demoTimer = null;
    }
  }

  private startPermissionPoll(): void {
    if (this.permissionPollTimer) return;
    // Automatically upgrade from Demo -> Global Hook as soon as user toggles macOS Accessibility on!
    this.permissionPollTimer = setInterval(() => {
      if (this.mode !== 'typing' || this.hookRunning) {
        this.stopPermissionPoll();
        return;
      }
      if (this.checkAccessibilityPermission(false) && this.hookModule) {
        this.stopPermissionPoll();
        this.stopDemo();
        this.startHook(this.hookModule);
        this.options.onStatusChanged(this.getStatus());
      }
    }, 2000);
  }

  private stopPermissionPoll(): void {
    if (this.permissionPollTimer) {
      clearInterval(this.permissionPollTimer);
      this.permissionPollTimer = null;
    }
  }
}
