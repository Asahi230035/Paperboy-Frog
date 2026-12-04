import {
  BASE_SERENDIPITY_CHANCE,
  DAILY_FORTUNE_SLIPS,
  DEFAULT_STAMP_CHARGE_TARGET,
  DUPLICATE_WAX_SEALS_BY_RARITY,
  formatBonusParcelToast,
  formatCloverSealsToast,
  formatPointsCritToast,
  getTreasureItem,
  REDEEM_COST_BY_RARITY,
  SERENDIPITY_COOLDOWN_MS,
  SERENDIPITY_WHISPERS,
  STAMP_POOL_ITEMS,
  WARDROBE_FIVE_COST,
  WARDROBE_POOL_ITEMS,
  WARDROBE_SINGLE_COST,
  type TreasureCatalogItem,
} from './treasureCatalog';
import {
  TreasureStateSchema,
  type DailyFortune,
  type TreasureDrawFortuneResult,
  type TreasureDrawOutcome,
  type TreasureHistoryEntry,
  type TreasureOpenBatchResult,
  type TreasureRarity,
  type TreasureSerendipityEvent,
  type TreasureState,
  type WearableSlot,
} from './types';

const MAX_HISTORY_ENTRIES = 20;
const UNOWNED_BIAS = 0.75;
const DAILY_FORTUNE_BONUS_POINTS = 100;

export function getTreasureDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getActiveDailyFortune(
  state: TreasureState,
  now: Date = new Date(),
): DailyFortune | null {
  if (!state.dailyFortune) return null;
  return state.dailyFortune.date === getTreasureDateKey(now) ? state.dailyFortune : null;
}

export function getEffectiveStampChargeTarget(
  baseTarget: number = DEFAULT_STAMP_CHARGE_TARGET,
  state?: TreasureState,
  now: Date = new Date(),
): number {
  const clamped = Math.max(50, Math.min(500, Math.round(baseTarget)));
  const active = state ? getActiveDailyFortune(state, now) : null;
  if (active?.buffKind === 'stamp_boost') {
    return Math.max(40, Math.round(clamped * 0.85));
  }
  return clamped;
}

export function getEffectiveWardrobeDrawCost(
  count: 1 | 5,
  state?: TreasureState,
  now: Date = new Date(),
): number {
  const base = count === 5 ? WARDROBE_FIVE_COST : WARDROBE_SINGLE_COST;
  const active = state ? getActiveDailyFortune(state, now) : null;
  if (active?.buffKind === 'wardrobe_discount') {
    return Math.round(base * 0.85);
  }
  return base;
}

export interface WardrobeRarityRates {
  N: number;
  R: number;
  SR: number;
  SSR: number;
  pityMode: 'none' | 'sr_pity' | 'ssr_soft' | 'ssr_hard';
}

export interface StampRarityRates {
  N: number;
  R: number;
  SR: number;
  pityMode: 'none' | 'sr_pity';
}

/**
 * Computes transparent effective probabilities for the Wardrobe Gacha pool.
 * - Base: N 55% / R 29% / SR 13% / SSR 3%
 * - SR+ hard pity on pull 10 (`pitySinceSr >= 9`)
 * - SSR soft pity starts on pull 26 (`pitySinceSsr >= 25`, +4%/pull), hard pity on pull 40 (`pitySinceSsr >= 39`)
 */
export function computeWardrobeRarityRates(
  pitySinceSr: number,
  pitySinceSsr: number,
): WardrobeRarityRates {
  if (pitySinceSsr >= 39) {
    return { N: 0, R: 0, SR: 0, SSR: 1, pityMode: 'ssr_hard' };
  }

  let ssr = 0.03;
  let pityMode: WardrobeRarityRates['pityMode'] = 'none';
  if (pitySinceSsr >= 25) {
    ssr = Math.min(0.95, 0.03 + (pitySinceSsr - 24) * 0.04);
    pityMode = 'ssr_soft';
  }

  if (pitySinceSr >= 9) {
    return {
      N: 0,
      R: 0,
      SR: Math.max(0, 1 - ssr),
      SSR: ssr,
      pityMode: 'sr_pity',
    };
  }

  const remaining = Math.max(0, 1 - ssr);
  const baseNonSsr = 0.55 + 0.29 + 0.13; // 0.97
  const n = (0.55 / baseNonSsr) * remaining;
  const r = (0.29 / baseNonSsr) * remaining;
  const sr = Math.max(0, 1 - ssr - n - r);
  return { N: n, R: r, SR: sr, SSR: ssr, pityMode };
}

/**
 * Computes transparent effective probabilities for the cumulative Stamp Parcel pool.
 * - Base: N 60% / R 28% / SR 12%
 * - SR hard pity on parcel 6 (`pitySinceSr >= 5`)
 */
export function computeStampRarityRates(pitySinceSr: number): StampRarityRates {
  if (pitySinceSr >= 5) {
    return { N: 0, R: 0, SR: 1, pityMode: 'sr_pity' };
  }
  return { N: 0.6, R: 0.28, SR: 0.12, pityMode: 'none' };
}

function appendHistory(
  history: readonly TreasureHistoryEntry[],
  entry: TreasureHistoryEntry,
): TreasureHistoryEntry[] {
  return [entry, ...history].slice(0, MAX_HISTORY_ENTRIES);
}

function makeHistoryId(prefix: string, now: Date, seq: number): string {
  return `${prefix}_${now.getTime()}_${seq}`;
}

function pickItemFromPoolWithUnownedBias(
  pool: readonly TreasureCatalogItem[],
  rarity: TreasureRarity,
  collection: Readonly<Record<string, number>>,
  rng: () => number,
): TreasureCatalogItem {
  const candidates = pool.filter((item) => item.rarity === rarity);
  const effective = candidates.length > 0 ? candidates : pool;
  const unowned = effective.filter((item) => !(collection[item.id] && collection[item.id]! > 0));
  const owned = effective.filter((item) => Boolean(collection[item.id] && collection[item.id]! > 0));

  let bucket = effective;
  if (unowned.length > 0 && owned.length > 0) {
    bucket = rng() < UNOWNED_BIAS ? unowned : owned;
  } else if (unowned.length > 0) {
    bucket = unowned;
  }

  const index = Math.floor(rng() * bucket.length) % bucket.length;
  return bucket[index]!;
}

/**
 * Creates a brand-new TreasureState with welcoming starter gifts so users can experience
 * both isolated tracks immediately:
 * - Transfers historical lifetime keystrokes 1:1 into `spendableKeystrokes` (min 100 starter points)
 * - Grants 1 welcome Stamp Parcel + up to 5 retroactive Stamp Parcels from historical typing
 */
export function createInitialTreasureState(
  historicalTotalKeystrokes = 0,
  baseStampTarget = DEFAULT_STAMP_CHARGE_TARGET,
): TreasureState {
  const safeHist = Math.max(0, Math.floor(historicalTotalKeystrokes));
  const safeTarget = Math.max(50, Math.floor(baseStampTarget));
  const retroactiveParcels = Math.min(5, Math.floor(safeHist / safeTarget));
  const remainderCharge = safeHist % safeTarget;

  return TreasureStateSchema.parse({
    spendableKeystrokes: Math.max(WARDROBE_SINGLE_COST, safeHist),
    spentKeystrokes: 0,
    stampChargeProgress: remainderCharge,
    pendingStampParcels: 1 + retroactiveParcels,
    totalStampParcelsOpened: 0,
    totalWardrobeDraws: 0,
    waxSeals: 0,
    stampPitySinceSr: 0,
    wardrobePitySinceSr: 0,
    wardrobePitySinceSsr: 0,
    collection: {},
    equipped: { head: null, desk: null, aura: null },
    dailyFortune: null,
    recentHistory: [],
    serendipityCount: 0,
    lastSerendipityAtMs: 0,
  });
}

export interface KeystrokeProcessOptions {
  baseStampTarget: number;
  enableSerendipity: boolean;
  personaId: string;
  now?: Date;
  rng?: () => number;
}

export interface KeystrokeProcessResult {
  state: TreasureState;
  effectiveStampTarget: number;
  parcelDropped: boolean;
  serendipity: TreasureSerendipityEvent | null;
}

/**
 * Processes a single real keystroke across BOTH isolated tracks:
 * 1. Cumulative stamp track (`stampChargeProgress` -> free `pendingStampParcels`, never spent)
 * 2. Spendable wardrobe points (`spendableKeystrokes += 1`, strictly additive here)
 * Plus optional low-probability typing serendipity guarded by a 45s cooldown.
 */
export function processTypingKeystroke(
  state: TreasureState,
  opts: KeystrokeProcessOptions,
): KeystrokeProcessResult {
  const now = opts.now ?? new Date();
  const rng = opts.rng ?? Math.random;
  const nowMs = now.getTime();
  const activeFortune = getActiveDailyFortune(state, now);
  const effectiveStampTarget = getEffectiveStampChargeTarget(opts.baseStampTarget, state, now);

  let nextSpendable = state.spendableKeystrokes + 1;
  let nextCharge = state.stampChargeProgress + 1;
  let nextPendingParcels = state.pendingStampParcels;
  let nextWaxSeals = state.waxSeals;
  let nextHistory = state.recentHistory;
  let nextSerendipityCount = state.serendipityCount;
  let nextLastSerendipityAtMs = state.lastSerendipityAtMs;
  let parcelDropped = false;

  if (nextCharge >= effectiveStampTarget) {
    const gained = Math.floor(nextCharge / effectiveStampTarget);
    nextPendingParcels += gained;
    nextCharge = nextCharge % effectiveStampTarget;
    parcelDropped = true;
  }

  let serendipity: TreasureSerendipityEvent | null = null;
  if (
    opts.enableSerendipity &&
    nowMs - state.lastSerendipityAtMs >= SERENDIPITY_COOLDOWN_MS
  ) {
    const triggerChance =
      activeFortune?.buffKind === 'serendipity_boost'
        ? BASE_SERENDIPITY_CHANCE * 1.6
        : BASE_SERENDIPITY_CHANCE;
    if (rng() < triggerChance) {
      nextLastSerendipityAtMs = nowMs;
      nextSerendipityCount += 1;
      const roll = rng();
      if (roll < 0.5) {
        const bonusPoints = 25;
        nextSpendable += bonusPoints;
        const toastText = formatPointsCritToast(opts.personaId, bonusPoints);
        serendipity = {
          kind: 'points_crit',
          toastText,
          pointsGained: bonusPoints,
          sealsGained: 0,
          parcelGained: false,
        };
        nextHistory = appendHistory(nextHistory, {
          id: makeHistoryId('ser', now, nextSerendipityCount),
          kind: 'serendipity',
          timestamp: now.toISOString(),
          summary: `灵感暴击：获赠 +${bonusPoints} 可用打字点数`,
        });
      } else if (roll < 0.78) {
        const seals = 2;
        nextWaxSeals += seals;
        const toastText = formatCloverSealsToast(opts.personaId, seals);
        serendipity = {
          kind: 'clover_seals',
          toastText,
          pointsGained: 0,
          sealsGained: seals,
          parcelGained: false,
        };
        nextHistory = appendHistory(nextHistory, {
          id: makeHistoryId('ser', now, nextSerendipityCount),
          kind: 'serendipity',
          timestamp: now.toISOString(),
          summary: `幸运四叶草：获赠 +${seals} 枚报社火漆印`,
        });
      } else if (roll < 0.9) {
        nextPendingParcels += 1;
        parcelDropped = true;
        const toastText = formatBonusParcelToast(opts.personaId);
        serendipity = {
          kind: 'bonus_parcel',
          toastText,
          pointsGained: 0,
          sealsGained: 0,
          parcelGained: true,
        };
        nextHistory = appendHistory(nextHistory, {
          id: makeHistoryId('ser', now, nextSerendipityCount),
          kind: 'serendipity',
          timestamp: now.toISOString(),
          summary: '天降加急邮差：额外获赠 1 个纪念邮票包',
        });
      } else {
        const idx = Math.floor(rng() * SERENDIPITY_WHISPERS.length) % SERENDIPITY_WHISPERS.length;
        const toastText = SERENDIPITY_WHISPERS[idx]!;
        serendipity = {
          kind: 'fortune_whisper',
          toastText,
          pointsGained: 0,
          sealsGained: 0,
          parcelGained: false,
        };
        nextHistory = appendHistory(nextHistory, {
          id: makeHistoryId('ser', now, nextSerendipityCount),
          kind: 'serendipity',
          timestamp: now.toISOString(),
          summary: `桌角签文彩蛋：${toastText.slice(0, 26)}`,
        });
      }
    }
  }

  return {
    state: {
      ...state,
      spendableKeystrokes: nextSpendable,
      stampChargeProgress: nextCharge,
      pendingStampParcels: nextPendingParcels,
      waxSeals: nextWaxSeals,
      recentHistory: nextHistory,
      serendipityCount: nextSerendipityCount,
      lastSerendipityAtMs: nextLastSerendipityAtMs,
    },
    effectiveStampTarget,
    parcelDropped,
    serendipity,
  };
}

/**
 * Opens up to `count` pending free Stamp Parcels (earned via cumulative typing).
 * Never deducts `spendableKeystrokes` or `totalKeystrokes`.
 */
export function rollStampParcelBatch(
  state: TreasureState,
  count: number,
  rng: () => number = Math.random,
  now: Date = new Date(),
): TreasureOpenBatchResult {
  const toOpen = Math.max(0, Math.min(count, state.pendingStampParcels));
  if (toOpen === 0) {
    return { outcomes: [], pointsSpent: 0, state };
  }

  let nextPending = state.pendingStampParcels;
  let nextOpened = state.totalStampParcelsOpened;
  let nextPitySr = state.stampPitySinceSr;
  let nextWaxSeals = state.waxSeals;
  const nextCollection: Record<string, number> = { ...state.collection };
  let nextHistory = state.recentHistory;
  const outcomes: TreasureDrawOutcome[] = [];

  for (let i = 0; i < toOpen; i += 1) {
    nextPending -= 1;
    nextOpened += 1;

    const rates = computeStampRarityRates(nextPitySr);
    const rRoll = rng();
    let rarity: TreasureRarity = 'N';
    if (rRoll < rates.SR) {
      rarity = 'SR';
    } else if (rRoll < rates.SR + rates.R) {
      rarity = 'R';
    } else {
      rarity = 'N';
    }

    const pityTriggered = rates.pityMode === 'sr_pity' ? 'sr_pity' : 'none';
    if (rarity === 'SR') {
      nextPitySr = 0;
    } else {
      nextPitySr += 1;
    }

    const item = pickItemFromPoolWithUnownedBias(STAMP_POOL_ITEMS, rarity, nextCollection, rng);
    const prevQty = nextCollection[item.id] ?? 0;
    const isNew = prevQty === 0;
    nextCollection[item.id] = prevQty + 1;

    const waxSealsGained = isNew ? 0 : DUPLICATE_WAX_SEALS_BY_RARITY[item.rarity];
    nextWaxSeals += waxSealsGained;

    outcomes.push({
      pool: 'stamp',
      itemId: item.id,
      name: item.name,
      slot: item.slot,
      rarity: item.rarity,
      flavor: item.flavor,
      isNew,
      waxSealsGained,
      pityTriggered,
    });

    nextHistory = appendHistory(nextHistory, {
      id: makeHistoryId('stp', now, i),
      kind: 'stamp_parcel',
      timestamp: now.toISOString(),
      summary: isNew
        ? `拆开邮票包获得新藏品 [${item.rarity}] ${item.name}`
        : `拆开邮票包获得 [${item.rarity}] ${item.name}（转化为 +${waxSealsGained} 火漆印）`,
      itemId: item.id,
      rarity: item.rarity,
      isNew,
    });
  }

  const nextState: TreasureState = {
    ...state,
    pendingStampParcels: nextPending,
    totalStampParcelsOpened: nextOpened,
    stampPitySinceSr: nextPitySr,
    waxSeals: nextWaxSeals,
    collection: nextCollection,
    recentHistory: nextHistory,
  };

  return { outcomes, pointsSpent: 0, state: nextState };
}

/**
 * Spends `spendableKeystrokes` to roll the Wardrobe Gacha (`count` = 1 or 5).
 * Strictly isolated: ONLY deducts `spendableKeystrokes` and increments `spentKeystrokes`.
 * NEVER alters lifetime typing counts or cumulative stamp progress.
 */
export function rollWardrobeGachaBatch(
  state: TreasureState,
  count: 1 | 5,
  rng: () => number = Math.random,
  now: Date = new Date(),
): TreasureOpenBatchResult {
  const cost = getEffectiveWardrobeDrawCost(count, state, now);
  if (state.spendableKeystrokes < cost) {
    throw new Error(`可用打字点数不足：本次需要 ${cost} 点，当前仅剩 ${state.spendableKeystrokes} 点。`);
  }

  let nextSpendable = state.spendableKeystrokes - cost;
  const nextSpent = state.spentKeystrokes + cost;
  let nextTotalDraws = state.totalWardrobeDraws;
  let nextPitySr = state.wardrobePitySinceSr;
  let nextPitySsr = state.wardrobePitySinceSsr;
  let nextWaxSeals = state.waxSeals;
  const nextCollection: Record<string, number> = { ...state.collection };
  let nextHistory = state.recentHistory;
  const outcomes: TreasureDrawOutcome[] = [];

  for (let i = 0; i < count; i += 1) {
    nextTotalDraws += 1;

    const rates = computeWardrobeRarityRates(nextPitySr, nextPitySsr);
    const rRoll = rng();
    let rarity: TreasureRarity = 'N';
    if (rRoll < rates.SSR) {
      rarity = 'SSR';
    } else if (rRoll < rates.SSR + rates.SR) {
      rarity = 'SR';
    } else if (rRoll < rates.SSR + rates.SR + rates.R) {
      rarity = 'R';
    } else {
      rarity = 'N';
    }

    let pityTriggered: TreasureDrawOutcome['pityTriggered'] = 'none';
    if (rarity === 'SSR' && (rates.pityMode === 'ssr_hard' || rates.pityMode === 'ssr_soft')) {
      pityTriggered = rates.pityMode;
    } else if ((rarity === 'SR' || rarity === 'SSR') && rates.pityMode === 'sr_pity') {
      pityTriggered = 'sr_pity';
    }

    if (rarity === 'SSR') {
      nextPitySsr = 0;
      nextPitySr = 0;
    } else if (rarity === 'SR') {
      nextPitySr = 0;
      nextPitySsr += 1;
    } else {
      nextPitySr += 1;
      nextPitySsr += 1;
    }

    const item = pickItemFromPoolWithUnownedBias(WARDROBE_POOL_ITEMS, rarity, nextCollection, rng);
    const prevQty = nextCollection[item.id] ?? 0;
    const isNew = prevQty === 0;
    nextCollection[item.id] = prevQty + 1;

    const waxSealsGained = isNew ? 0 : DUPLICATE_WAX_SEALS_BY_RARITY[item.rarity];
    nextWaxSeals += waxSealsGained;

    outcomes.push({
      pool: 'wardrobe',
      itemId: item.id,
      name: item.name,
      slot: item.slot,
      rarity: item.rarity,
      flavor: item.flavor,
      isNew,
      waxSealsGained,
      pityTriggered,
    });

    nextHistory = appendHistory(nextHistory, {
      id: makeHistoryId('wdr', now, i),
      kind: 'wardrobe_gacha',
      timestamp: now.toISOString(),
      summary: isNew
        ? `装扮扭蛋解锁 [${item.rarity}] ${item.name}`
        : `装扮扭蛋抽到 [${item.rarity}] ${item.name}（转化为 +${waxSealsGained} 火漆印）`,
      itemId: item.id,
      rarity: item.rarity,
      isNew,
    });
  }

  nextSpendable = Math.max(0, nextSpendable);

  const nextState: TreasureState = {
    ...state,
    spendableKeystrokes: nextSpendable,
    spentKeystrokes: nextSpent,
    totalWardrobeDraws: nextTotalDraws,
    wardrobePitySinceSr: nextPitySr,
    wardrobePitySinceSsr: nextPitySsr,
    waxSeals: nextWaxSeals,
    collection: nextCollection,
    recentHistory: nextHistory,
  };

  return { outcomes, pointsSpent: cost, state: nextState };
}

export function equipTreasureItem(
  state: TreasureState,
  slot: WearableSlot,
  itemId: string | null,
): TreasureState {
  if (itemId === null) {
    return {
      ...state,
      equipped: {
        ...state.equipped,
        [slot]: null,
      },
    };
  }

  const item = getTreasureItem(itemId);
  if (!item) {
    throw new Error(`找不到对应装扮：${itemId}`);
  }
  if (item.slot !== slot) {
    throw new Error(`物品「${item.name}」不属于当前穿戴槽位。`);
  }
  if (!(state.collection[itemId] && state.collection[itemId]! > 0)) {
    throw new Error(`尚未解锁「${item.name}」，无法穿戴。`);
  }

  return {
    ...state,
    equipped: {
      ...state.equipped,
      [slot]: itemId,
    },
  };
}

export function redeemTreasureItem(
  state: TreasureState,
  itemId: string,
  now: Date = new Date(),
): TreasureState {
  const item = getTreasureItem(itemId);
  if (!item) {
    throw new Error(`找不到对应图鉴物品：${itemId}`);
  }
  if (state.collection[itemId] && state.collection[itemId]! > 0) {
    throw new Error(`「${item.name}」已在收藏册中，无需重复兑换。`);
  }
  const cost = REDEEM_COST_BY_RARITY[item.rarity];
  if (state.waxSeals < cost) {
    throw new Error(`火漆印不足：兑换「${item.name}」需要 ${cost} 枚，当前仅剩 ${state.waxSeals} 枚。`);
  }

  const nextCollection: Record<string, number> = {
    ...state.collection,
    [itemId]: 1,
  };
  const nextHistory = appendHistory(state.recentHistory, {
    id: makeHistoryId('rdm', now, 0),
    kind: 'redeem',
    timestamp: now.toISOString(),
    summary: `消耗 ${cost} 火漆印兑换 [${item.rarity}] ${item.name}`,
    itemId: item.id,
    rarity: item.rarity,
    isNew: true,
  });

  return {
    ...state,
    waxSeals: state.waxSeals - cost,
    collection: nextCollection,
    recentHistory: nextHistory,
  };
}

export function rollDailyFortune(
  state: TreasureState,
  rng: () => number = Math.random,
  now: Date = new Date(),
): TreasureDrawFortuneResult {
  const existing = getActiveDailyFortune(state, now);
  if (existing) {
    return {
      alreadyDrawnToday: true,
      fortune: existing,
      bonusPointsGranted: 0,
      state,
    };
  }

  const totalWeight = DAILY_FORTUNE_SLIPS.reduce((sum, s) => sum + s.weight, 0);
  let target = rng() * totalWeight;
  let picked = DAILY_FORTUNE_SLIPS[0]!;
  for (const slip of DAILY_FORTUNE_SLIPS) {
    target -= slip.weight;
    if (target <= 0) {
      picked = slip;
      break;
    }
  }

  const fortune: DailyFortune = {
    date: getTreasureDateKey(now),
    slipId: picked.slipId,
    grade: picked.grade,
    title: picked.title,
    goodFor: picked.goodFor,
    avoidFor: picked.avoidFor,
    frogNote: picked.frogNote,
    buffKind: picked.buffKind,
    buffLabel: picked.buffLabel,
  };

  const bonusPointsGranted =
    fortune.buffKind === 'bonus_points' ? DAILY_FORTUNE_BONUS_POINTS : 0;

  const nextState: TreasureState = {
    ...state,
    spendableKeystrokes: state.spendableKeystrokes + bonusPointsGranted,
    dailyFortune: fortune,
    recentHistory: appendHistory(state.recentHistory, {
      id: makeHistoryId('ftn', now, 0),
      kind: 'fortune',
      timestamp: now.toISOString(),
      summary: `今日抽签：${fortune.grade} · ${fortune.title}`,
    }),
  };

  return {
    alreadyDrawnToday: false,
    fortune,
    bonusPointsGranted,
    state: nextState,
  };
}
