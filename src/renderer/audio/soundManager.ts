import { AudioSettingsSchema, type AudioSettings } from '@shared/types';
import { buildAssetUrl } from '../pet/manifest';

export type SoundEffectId =
  | 'bubble_open'
  | 'chip_click'
  | 'pet_click'
  | 'deliver_bell'
  | 'feedback_up'
  | 'feedback_down'
  | 'fish_splash'
  | 'fish_catch'
  | 'paper_rustle'
  | 'hop_land'
  | 'frog_croak'
  | 'type_clack'
  | 'type_bell'
  | 'parcel_drop'
  | 'parcel_open'
  | 'parcel_rare'
  | 'parcel_ssr';

export type SoundCategory = 'ui' | 'activity' | 'croak';

const EFFECT_CATEGORY: Record<SoundEffectId, SoundCategory> = {
  bubble_open: 'ui',
  chip_click: 'ui',
  pet_click: 'ui',
  deliver_bell: 'ui',
  feedback_up: 'ui',
  feedback_down: 'ui',
  fish_splash: 'activity',
  fish_catch: 'activity',
  paper_rustle: 'activity',
  hop_land: 'activity',
  frog_croak: 'croak',
  type_clack: 'activity',
  type_bell: 'activity',
  parcel_drop: 'activity',
  parcel_open: 'ui',
  parcel_rare: 'ui',
  parcel_ssr: 'ui',
};

/**
 * Checks whether the current local hour falls within the configured night quiet window.
 * Supports wrap-around overnight windows (e.g. 23 -> 7) and daytime windows (e.g. 13 -> 15).
 */
export function isInQuietHours(hour: number, startHour: number, endHour: number): boolean {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  const start = ((Math.floor(startHour) % 24) + 24) % 24;
  const end = ((Math.floor(endHour) % 24) + 24) % 24;
  if (start === end) return false;
  if (start < end) {
    return h >= start && h < end;
  }
  return h >= start || h < end;
}

/**
 * Pure policy check deciding whether a given sound effect should play right now.
 * Pass `bypassQuietHours = true` for explicit preview buttons in Settings.
 */
export function shouldPlaySound(
  effect: SoundEffectId,
  settings: AudioSettings,
  hour = new Date().getHours(),
  bypassQuietHours = false,
): boolean {
  if (!settings.enabled || settings.muted || settings.volume <= 0) {
    return false;
  }
  if (
    !bypassQuietHours &&
    settings.quietHoursEnabled &&
    isInQuietHours(hour, settings.quietStartHour, settings.quietEndHour)
  ) {
    return false;
  }

  const category = EFFECT_CATEGORY[effect];
  if (category === 'ui') return settings.enableUiSounds;
  if (category === 'activity') return settings.enableActivitySounds;
  return settings.enableAmbientCroak;
}

/**
 * Lightweight Web Audio API retro pixel sound synthesizer with optional `assets/audio/*.wav`
 * custom file overrides, soft low-pass filtering, pitch jitter, and ambient croak cooldown.
 */
export class PixelSoundManager {
  private ctx: AudioContext | null = null;
  private settings: AudioSettings = AudioSettingsSchema.parse({});
  private customBuffers = new Map<SoundEffectId, AudioBuffer | null>();
  private loadingOverrides = new Set<SoundEffectId>();
  private lastCroakAtMs = 0;

  updateSettings(next: AudioSettings): void {
    this.settings = AudioSettingsSchema.parse(next);
  }

  getSettings(): AudioSettings {
    return this.settings;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private preloadCustomOverride(effect: SoundEffectId, ctx: AudioContext): void {
    if (this.customBuffers.has(effect) || this.loadingOverrides.has(effect)) return;
    this.loadingOverrides.add(effect);

    void (async () => {
      for (const ext of ['wav', 'ogg']) {
        try {
          const res = await fetch(buildAssetUrl(`audio/${effect}.${ext}`));
          if (!res.ok) continue;
          const arrayBuf = await res.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          this.customBuffers.set(effect, decoded);
          return;
        } catch {
          // Try next extension or fall back to built-in synth
        }
      }
      this.customBuffers.set(effect, null);
    })().finally(() => {
      this.loadingOverrides.delete(effect);
    });
  }

  /**
   * Plays a sound effect obeying mute, category toggles, and quiet-hours rules.
   */
  play(effect: SoundEffectId, options?: { preview?: boolean; force?: boolean }): boolean {
    const preview = Boolean(options?.preview);
    const force = Boolean(options?.force);

    if (!force && !shouldPlaySound(effect, this.settings, new Date().getHours(), preview)) {
      return false;
    }

    if (effect === 'frog_croak' && !preview && !force) {
      const now = Date.now();
      if (now - this.lastCroakAtMs < 35_000) {
        return false;
      }
      this.lastCroakAtMs = now;
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    const masterVol = Math.max(0.05, Math.min(1, this.settings.volume)) * 0.42;
    const customBuf = this.customBuffers.get(effect);
    if (customBuf) {
      this.playBuffer(ctx, customBuf, masterVol, effect === 'frog_croak' ? 0.12 : 0.04);
      return true;
    }
    if (!this.customBuffers.has(effect)) {
      this.preloadCustomOverride(effect, ctx);
    }

    this.synthesize(ctx, effect, masterVol);
    return true;
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
  }

  private playBuffer(
    ctx: AudioContext,
    buffer: AudioBuffer,
    volume: number,
    pitchJitter: number,
  ): void {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  private tone(
    ctx: AudioContext,
    opts: {
      type: OscillatorType;
      freqStart: number;
      freqEnd?: number;
      startOffset?: number;
      duration: number;
      gainPeak: number;
      filterHz?: number;
    },
  ): void {
    const now = ctx.currentTime + (opts.startOffset ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.freqStart, now);
    if (opts.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.freqEnd), now + opts.duration);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(opts.filterHz ?? 2200, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(opts.gainPeak, now + Math.min(0.014, opts.duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + opts.duration + 0.02);
  }

  private noiseBurst(
    ctx: AudioContext,
    opts: {
      duration: number;
      startOffset?: number;
      gainPeak: number;
      bandpassHz: number;
      q?: number;
    },
  ): void {
    const now = ctx.currentTime + (opts.startOffset ?? 0);
    const frameCount = Math.max(1, Math.floor(ctx.sampleRate * opts.duration));
    const buffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < frameCount; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(opts.bandpassHz, now);
    filter.Q.setValueAtTime(opts.q ?? 1.4, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(opts.gainPeak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.start(now);
    src.stop(now + opts.duration + 0.02);
  }

  private synthesize(ctx: AudioContext, effect: SoundEffectId, vol: number): void {
    const jitter = 1 + (Math.random() * 2 - 1) * 0.04;

    switch (effect) {
      case 'bubble_open':
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 420 * jitter,
          freqEnd: 640 * jitter,
          duration: 0.085,
          gainPeak: vol * 0.75,
          filterHz: 1800,
        });
        this.tone(ctx, {
          type: 'sine',
          freqStart: 660 * jitter,
          freqEnd: 790 * jitter,
          startOffset: 0.055,
          duration: 0.075,
          gainPeak: vol * 0.55,
          filterHz: 2000,
        });
        break;

      case 'chip_click':
        this.tone(ctx, {
          type: 'square',
          freqStart: 780 * jitter,
          freqEnd: 520 * jitter,
          duration: 0.045,
          gainPeak: vol * 0.42,
          filterHz: 1500,
        });
        break;

      case 'pet_click':
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 360 * jitter,
          freqEnd: 540 * jitter,
          duration: 0.09,
          gainPeak: vol * 0.65,
          filterHz: 1600,
        });
        break;

      case 'deliver_bell':
        // Vintage postal brass double chime (C6 -> E6 -> G6)
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 1046.5,
          duration: 0.16,
          gainPeak: vol * 0.75,
          filterHz: 2800,
        });
        this.tone(ctx, {
          type: 'sine',
          freqStart: 1318.5,
          startOffset: 0.09,
          duration: 0.22,
          gainPeak: vol * 0.85,
          filterHz: 3200,
        });
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 1567.98,
          startOffset: 0.19,
          duration: 0.28,
          gainPeak: vol * 0.7,
          filterHz: 3200,
        });
        break;

      case 'feedback_up':
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 587.3,
          duration: 0.09,
          gainPeak: vol * 0.7,
        });
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 784.0,
          startOffset: 0.07,
          duration: 0.11,
          gainPeak: vol * 0.75,
        });
        this.tone(ctx, {
          type: 'sine',
          freqStart: 1046.5,
          startOffset: 0.15,
          duration: 0.16,
          gainPeak: vol * 0.7,
        });
        break;

      case 'feedback_down':
        this.noiseBurst(ctx, {
          duration: 0.08,
          gainPeak: vol * 0.4,
          bandpassHz: 1400,
          q: 1.8,
        });
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 420,
          freqEnd: 310,
          startOffset: 0.03,
          duration: 0.12,
          gainPeak: vol * 0.48,
          filterHz: 1100,
        });
        break;

      case 'fish_splash':
        this.noiseBurst(ctx, {
          duration: 0.12,
          gainPeak: vol * 0.42,
          bandpassHz: 1100,
          q: 1.2,
        });
        this.tone(ctx, {
          type: 'sine',
          freqStart: 520 * jitter,
          freqEnd: 240 * jitter,
          startOffset: 0.02,
          duration: 0.13,
          gainPeak: vol * 0.45,
          filterHz: 1200,
        });
        break;

      case 'fish_catch':
        this.noiseBurst(ctx, {
          duration: 0.09,
          gainPeak: vol * 0.35,
          bandpassHz: 1600,
        });
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 523.25 * jitter,
          freqEnd: 880 * jitter,
          startOffset: 0.04,
          duration: 0.14,
          gainPeak: vol * 0.6,
        });
        break;

      case 'paper_rustle':
        this.noiseBurst(ctx, {
          duration: 0.11,
          gainPeak: vol * 0.34,
          bandpassHz: 2400,
          q: 0.9,
        });
        this.noiseBurst(ctx, {
          duration: 0.08,
          startOffset: 0.12,
          gainPeak: vol * 0.24,
          bandpassHz: 2900,
          q: 1.1,
        });
        break;

      case 'hop_land':
        this.tone(ctx, {
          type: 'sine',
          freqStart: 190 * jitter,
          freqEnd: 95,
          duration: 0.075,
          gainPeak: vol * 0.42,
          filterHz: 600,
        });
        break;

      case 'frog_croak': {
        // Organic dual-pulse retro frog "ribbit" with +-12% pitch jitter
        const croakPitch = 1 + (Math.random() * 2 - 1) * 0.12;
        this.tone(ctx, {
          type: 'sawtooth',
          freqStart: 165 * croakPitch,
          freqEnd: 235 * croakPitch,
          duration: 0.095,
          gainPeak: vol * 0.38,
          filterHz: 780,
        });
        this.tone(ctx, {
          type: 'sawtooth',
          freqStart: 195 * croakPitch,
          freqEnd: 295 * croakPitch,
          startOffset: 0.12,
          duration: 0.12,
          gainPeak: vol * 0.42,
          filterHz: 900,
        });
        break;
      }

      case 'type_clack': {
        // Soft vintage mechanical typewriter keystroke tap (+-8% pitch jitter, never harsh)
        const keyJitter = 1 + (Math.random() * 2 - 1) * 0.08;
        this.noiseBurst(ctx, {
          duration: 0.028,
          gainPeak: vol * 0.28,
          bandpassHz: 1950 * keyJitter,
          q: 2.0,
        });
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 270 * keyJitter,
          freqEnd: 135 * keyJitter,
          duration: 0.032,
          gainPeak: vol * 0.25,
          filterHz: 900,
        });
        break;
      }

      case 'type_bell': {
        // Crisp warm brass carriage-return "DING!"
        this.tone(ctx, {
          type: 'sine',
          freqStart: 1567.98,
          duration: 0.26,
          gainPeak: vol * 0.55,
          filterHz: 3400,
        });
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 2349.32,
          startOffset: 0.012,
          duration: 0.18,
          gainPeak: vol * 0.26,
          filterHz: 3600,
        });
        break;
      }

      case 'parcel_drop': {
        // Gentle mailbox chime when a cumulative Stamp Parcel drops
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 659.25,
          duration: 0.1,
          gainPeak: vol * 0.52,
          filterHz: 2400,
        });
        this.tone(ctx, {
          type: 'sine',
          freqStart: 880,
          startOffset: 0.08,
          duration: 0.16,
          gainPeak: vol * 0.6,
          filterHz: 2800,
        });
        break;
      }

      case 'parcel_open': {
        // Kraft paper rip + cozy pop
        this.noiseBurst(ctx, {
          duration: 0.09,
          gainPeak: vol * 0.34,
          bandpassHz: 2200,
          q: 1.0,
        });
        this.tone(ctx, {
          type: 'triangle',
          freqStart: 523.25 * jitter,
          freqEnd: 783.99 * jitter,
          startOffset: 0.04,
          duration: 0.12,
          gainPeak: vol * 0.58,
          filterHz: 2200,
        });
        break;
      }

      case 'parcel_rare': {
        // Bright 3-note ascending vintage chime for R / SR drops
        const notes = [587.33, 783.99, 1046.5];
        notes.forEach((freq, idx) => {
          this.tone(ctx, {
            type: idx === 2 ? 'sine' : 'triangle',
            freqStart: freq,
            startOffset: idx * 0.075,
            duration: 0.16,
            gainPeak: vol * (0.62 + idx * 0.06),
            filterHz: 3000,
          });
        });
        break;
      }

      case 'parcel_ssr': {
        // Warm sparkling 4-note celebratory chord arpeggio for SSR treasure
        const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
        notes.forEach((freq, idx) => {
          this.tone(ctx, {
            type: idx % 2 === 0 ? 'triangle' : 'sine',
            freqStart: freq,
            startOffset: idx * 0.065,
            duration: idx === notes.length - 1 ? 0.34 : 0.18,
            gainPeak: vol * 0.72,
            filterHz: 3400,
          });
        });
        break;
      }
    }
  }
}

export const sharedSoundManager = new PixelSoundManager();
