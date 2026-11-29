import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { TypingStatsSchema, type TypingStats } from '@shared/types';

const MAX_DAILY_HISTORY_DAYS = 365;
const FLUSH_DEBOUNCE_MS = 1500;

export function getLocalDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Durable long-term typing statistics store persisted atomically to `<userData>/typing_stats.json`.
 * Tracks cumulative lifetime keystrokes, daily history (up to 365 days), total enters, and peak KPM
 * without ever storing any actual characters or typed text.
 */
export class TypingStatsStore {
  private readonly filePath: string;
  private readonly onFlushed?: (stats: TypingStats) => void;
  private cache: TypingStats;
  private dirty = false;
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(filePath: string, onFlushed?: (stats: TypingStats) => void) {
    this.filePath = filePath;
    this.onFlushed = onFlushed;
    this.cache = this.loadFromDisk();
  }

  private loadFromDisk(): TypingStats {
    if (!existsSync(this.filePath)) {
      return TypingStatsSchema.parse({ todayDate: getLocalDateKey() });
    }
    try {
      const raw = readFileSync(this.filePath, 'utf8');
      const parsed = TypingStatsSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        return TypingStatsSchema.parse({ todayDate: getLocalDateKey() });
      }
      return this.syncDate(parsed.data, new Date());
    } catch {
      return TypingStatsSchema.parse({ todayDate: getLocalDateKey() });
    }
  }

  private syncDate(stats: TypingStats, now: Date): TypingStats {
    const todayKey = getLocalDateKey(now);
    if (stats.todayDate === todayKey) {
      return stats;
    }
    return {
      ...stats,
      todayDate: todayKey,
      todayKeystrokes: stats.dailyHistory[todayKey] ?? 0,
    };
  }

  private pruneDailyHistory(history: Record<string, number>): Record<string, number> {
    const keys = Object.keys(history).sort();
    if (keys.length <= MAX_DAILY_HISTORY_DAYS) {
      return history;
    }
    const kept = keys.slice(keys.length - MAX_DAILY_HISTORY_DAYS);
    const next: Record<string, number> = {};
    for (const k of kept) {
      const val = history[k];
      if (typeof val === 'number') {
        next[k] = val;
      }
    }
    return next;
  }

  private writeAtomic(stats: TypingStats): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(stats, null, 2), 'utf8');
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

  get(now: Date = new Date()): TypingStats {
    this.cache = this.syncDate(this.cache, now);
    return this.cache;
  }

  recordKeystroke(
    input: { kind: 'key' | 'enter' | 'backspace' | 'space'; kpm: number },
    now: Date = new Date(),
  ): TypingStats {
    const todayKey = getLocalDateKey(now);
    const base = this.syncDate(this.cache, now);
    const nextToday = base.todayKeystrokes + 1;
    const nextHistory = this.pruneDailyHistory({
      ...base.dailyHistory,
      [todayKey]: nextToday,
    });
    const nowIso = now.toISOString();
    const roundedKpm = Math.max(0, Math.round(input.kpm));

    this.cache = {
      totalKeystrokes: base.totalKeystrokes + 1,
      todayKeystrokes: nextToday,
      todayDate: todayKey,
      totalEnters: base.totalEnters + (input.kind === 'enter' ? 1 : 0),
      peakKpm: Math.max(base.peakKpm, roundedKpm),
      dailyHistory: nextHistory,
      firstTypedAt: base.firstTypedAt ?? nowIso,
      lastTypedAt: nowIso,
    };

    this.scheduleFlush();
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
      this.onFlushed?.(this.cache);
    } catch (err) {
      console.error('[typingStatsStore] Failed to persist typing stats:', err);
    }
  }

  reset(now: Date = new Date()): TypingStats {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    this.cache = TypingStatsSchema.parse({ todayDate: getLocalDateKey(now) });
    this.dirty = false;
    try {
      this.writeAtomic(this.cache);
    } catch (err) {
      console.error('[typingStatsStore] Failed to reset typing stats:', err);
    }
    return this.cache;
  }
}
