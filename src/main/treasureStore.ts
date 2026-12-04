import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  createInitialTreasureState,
  DEFAULT_STAMP_CHARGE_TARGET,
  equipTreasureItem,
  processTypingKeystroke,
  redeemTreasureItem,
  rollDailyFortune,
  rollStampParcelBatch,
  rollWardrobeGachaBatch,
  TreasureStateSchema,
  type KeystrokeProcessResult,
  type TreasureDrawFortuneResult,
  type TreasureOpenBatchResult,
  type TreasureState,
  type WearableSlot,
} from '@shared/index';

const FLUSH_DEBOUNCE_MS = 1500;

export interface TreasureStoreOptions {
  filePath: string;
  initialLifetimeKeystrokes?: number;
  baseStampTarget?: number;
  rng?: () => number;
  onChanged?: (state: TreasureState) => void;
}

/**
 * Atomic local-first persistence store for the Treasure Box gameplay system (`<userData>/treasure_box.json`).
 * Maintains strict isolation between:
 *  - Lifetime cumulative typing counts (owned by `TypingStatsStore`, never decremented), and
 *  - Spendable typing points (`spendableKeystrokes`, grows 1:1 with real keystrokes and is spent on wardrobe gacha).
 */
export class TreasureStore {
  private readonly filePath: string;
  private readonly rng: () => number;
  private readonly onChanged?: (state: TreasureState) => void;
  private cache: TreasureState;
  private dirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: TreasureStoreOptions) {
    this.filePath = options.filePath;
    this.rng = options.rng ?? Math.random;
    this.onChanged = options.onChanged;
    this.cache = this.loadFromDisk(
      options.initialLifetimeKeystrokes ?? 0,
      options.baseStampTarget ?? DEFAULT_STAMP_CHARGE_TARGET,
    );
  }

  private loadFromDisk(initialLifetimeKeystrokes: number, baseStampTarget: number): TreasureState {
    if (!existsSync(this.filePath)) {
      const fresh = createInitialTreasureState(initialLifetimeKeystrokes, baseStampTarget);
      try {
        this.writeAtomic(fresh);
      } catch (err) {
        console.error('[treasureStore] Failed to write initial treasure state:', err);
      }
      return fresh;
    }

    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = TreasureStateSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        return createInitialTreasureState(initialLifetimeKeystrokes, baseStampTarget);
      }
      return parsed.data;
    } catch {
      return createInitialTreasureState(initialLifetimeKeystrokes, baseStampTarget);
    }
  }

  private writeAtomic(state: TreasureState): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    renameSync(tmpPath, this.filePath);
  }

  private scheduleFlush(): void {
    this.dirty = true;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, FLUSH_DEBOUNCE_MS);
  }

  private commitImmediate(next: TreasureState): TreasureState {
    this.cache = next;
    this.dirty = true;
    this.flush();
    return this.cache;
  }

  get(): TreasureState {
    return this.cache;
  }

  recordKeystroke(
    opts: {
      baseStampTarget: number;
      enableSerendipity: boolean;
      personaId: string;
    },
    now: Date = new Date(),
  ): KeystrokeProcessResult {
    const result = processTypingKeystroke(this.cache, {
      baseStampTarget: opts.baseStampTarget,
      enableSerendipity: opts.enableSerendipity,
      personaId: opts.personaId,
      now,
      rng: this.rng,
    });
    this.cache = result.state;
    if (result.parcelDropped || result.serendipity) {
      this.dirty = true;
      this.flush();
    } else {
      this.scheduleFlush();
    }
    return result;
  }

  openStampParcels(count = 1, now: Date = new Date()): TreasureOpenBatchResult {
    const result = rollStampParcelBatch(this.cache, count, this.rng, now);
    if (result.outcomes.length > 0) {
      this.commitImmediate(result.state);
    }
    return { ...result, state: this.cache };
  }

  rollWardrobe(count: 1 | 5 = 1, now: Date = new Date()): TreasureOpenBatchResult {
    const result = rollWardrobeGachaBatch(this.cache, count, this.rng, now);
    this.commitImmediate(result.state);
    return { ...result, state: this.cache };
  }

  equip(slot: WearableSlot, itemId: string | null): TreasureState {
    const next = equipTreasureItem(this.cache, slot, itemId);
    return this.commitImmediate(next);
  }

  redeem(itemId: string, now: Date = new Date()): TreasureState {
    const next = redeemTreasureItem(this.cache, itemId, now);
    return this.commitImmediate(next);
  }

  drawDailyFortune(now: Date = new Date()): TreasureDrawFortuneResult {
    const result = rollDailyFortune(this.cache, this.rng, now);
    if (!result.alreadyDrawnToday) {
      this.commitImmediate(result.state);
    }
    return { ...result, state: this.cache };
  }

  reset(baseStampTarget = DEFAULT_STAMP_CHARGE_TARGET): TreasureState {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    const fresh = createInitialTreasureState(0, baseStampTarget);
    this.cache = fresh;
    this.dirty = false;
    try {
      this.writeAtomic(this.cache);
      this.onChanged?.(this.cache);
    } catch (err) {
      console.error('[treasureStore] Failed to reset treasure state:', err);
    }
    return this.cache;
  }

  flush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (!this.dirty) return;
    try {
      this.writeAtomic(this.cache);
      this.dirty = false;
      this.onChanged?.(this.cache);
    } catch (err) {
      console.error('[treasureStore] Failed to persist treasure state:', err);
    }
  }
}
