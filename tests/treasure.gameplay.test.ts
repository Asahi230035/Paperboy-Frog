import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeStampRarityRates,
  computeWardrobeRarityRates,
  createInitialTreasureState,
  DUPLICATE_WAX_SEALS_BY_RARITY,
  equipTreasureItem,
  getEffectiveStampChargeTarget,
  getEffectiveWardrobeDrawCost,
  processTypingKeystroke,
  REDEEM_COST_BY_RARITY,
  redeemTreasureItem,
  rollDailyFortune,
  rollStampParcelBatch,
  rollWardrobeGachaBatch,
  SERENDIPITY_COOLDOWN_MS,
  TREASURE_CATALOG,
  TreasureStateSchema,
} from '@shared/index';
import { TreasureStore } from '../src/main/treasureStore';
import { TypingStatsStore } from '../src/main/typingStatsStore';
import {
  CLIP_HEAD_ANCHORS,
  TreasureManifestSchema,
} from '../src/renderer/pet/accessoryRenderer';
import { SpriteManifestSchema } from '../src/renderer/pet/manifest';

function makeSeededRng(seed = 123456789): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('Treasure Gameplay — Dual-Counter Isolation, Pity & Assets', () => {
  it('keeps lifetime cumulative typing strictly isolated from spendable wardrobe points', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paperboy-treasure-iso-'));
    try {
      const typingStats = new TypingStatsStore(join(dir, 'typing_stats.json'));
      const treasure = new TreasureStore({
        filePath: join(dir, 'treasure_box.json'),
        initialLifetimeKeystrokes: 0,
        baseStampTarget: 150,
        rng: () => 0.99, // prevent serendipity noise
      });

      // Starter state: 100 starter points + 1 welcome stamp parcel
      expect(treasure.get().spendableKeystrokes).toBe(100);
      expect(treasure.get().pendingStampParcels).toBe(1);

      // Simulate 150 real keystrokes -> both tracks advance 1:1, and cumulative stamp parcel drops!
      const t0 = new Date('2026-12-04T10:00:00Z');
      let droppedCount = 0;
      for (let i = 0; i < 150; i += 1) {
        typingStats.recordKeystroke({ kind: 'key', kpm: 180 }, t0);
        const res = treasure.recordKeystroke(
          { baseStampTarget: 150, enableSerendipity: false, personaId: 'gentle_traveler' },
          t0,
        );
        if (res.parcelDropped) droppedCount += 1;
      }

      expect(droppedCount).toBe(1);
      expect(typingStats.get(t0).totalKeystrokes).toBe(150);
      expect(treasure.get().spendableKeystrokes).toBe(250);
      expect(treasure.get().pendingStampParcels).toBe(2);
      expect(treasure.get().stampChargeProgress).toBe(0);

      // Spend 100 spendable points on Wardrobe Gacha -> lifetime totalKeystrokes MUST NOT decrease!
      const drawRes = treasure.rollWardrobe(1, t0);
      expect(drawRes.pointsSpent).toBe(100);
      expect(drawRes.outcomes).toHaveLength(1);
      expect(drawRes.outcomes[0]!.pool).toBe('wardrobe');
      expect(treasure.get().spendableKeystrokes).toBe(150);
      expect(treasure.get().spentKeystrokes).toBe(100);
      expect(typingStats.get(t0).totalKeystrokes).toBe(150);
      expect(treasure.get().pendingStampParcels).toBe(2);

      // Opening cumulative Stamp Parcels MUST NOT spend any spendableKeystrokes!
      const stampRes = treasure.openStampParcels(2, t0);
      expect(stampRes.pointsSpent).toBe(0);
      expect(stampRes.outcomes).toHaveLength(2);
      expect(stampRes.outcomes.every((o) => o.pool === 'stamp')).toBe(true);
      expect(treasure.get().spendableKeystrokes).toBe(150);
      expect(treasure.get().pendingStampParcels).toBe(0);
      expect(typingStats.get(t0).totalKeystrokes).toBe(150);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces Wardrobe SR+ hard pity at pull 10 and SSR soft/hard pity across pulls 26..40', () => {
    const r0 = computeWardrobeRarityRates(0, 0);
    expect(r0.SSR).toBeCloseTo(0.03, 5);
    expect(r0.pityMode).toBe('none');

    const rSrPity = computeWardrobeRarityRates(9, 9);
    expect(rSrPity.N).toBe(0);
    expect(rSrPity.R).toBe(0);
    expect(rSrPity.SR + rSrPity.SSR).toBeCloseTo(1, 6);
    expect(rSrPity.pityMode).toBe('sr_pity');

    const rSsrSoft26 = computeWardrobeRarityRates(0, 25);
    expect(rSsrSoft26.pityMode).toBe('ssr_soft');
    expect(rSsrSoft26.SSR).toBeCloseTo(0.07, 5);

    const rSsrHard40 = computeWardrobeRarityRates(0, 39);
    expect(rSsrHard40.pityMode).toBe('ssr_hard');
    expect(rSsrHard40.SSR).toBe(1);

    // Worst-case RNG (always 0.999) still triggers SR+ on 10th pull and SSR on 40th pull!
    let state = TreasureStateSchema.parse({ spendableKeystrokes: 5000 });
    const rarities: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      const res = rollWardrobeGachaBatch(state, 1, () => 0.999);
      state = res.state;
      rarities.push(res.outcomes[0]!.rarity);
    }
    expect(rarities[9]).toBe('SR');
    expect(rarities[39]).toBe('SSR');
    expect(state.wardrobePitySinceSsr).toBe(0);
  });

  it('enforces Stamp Parcel SR hard pity at parcel 6 and produces realistic Monte Carlo rates', () => {
    expect(computeStampRarityRates(5).SR).toBe(1);

    const state = TreasureStateSchema.parse({ pendingStampParcels: 6 });
    const res = rollStampParcelBatch(state, 6, () => 0.999);
    expect(res.outcomes).toHaveLength(6);
    expect(res.outcomes[5]!.rarity).toBe('SR');
    expect(res.outcomes[5]!.pityTriggered).toBe('sr_pity');

    // Monte Carlo distribution check (5000 wardrobe pulls with seeded PRNG)
    const rng = makeSeededRng(20261204);
    let mcState = TreasureStateSchema.parse({ spendableKeystrokes: 600_000 });
    const counts = { N: 0, R: 0, SR: 0, SSR: 0 };
    for (let i = 0; i < 1000; i += 1) {
      const batch = rollWardrobeGachaBatch(mcState, 5, rng);
      mcState = batch.state;
      for (const out of batch.outcomes) {
        counts[out.rarity] += 1;
      }
    }
    const total = counts.N + counts.R + counts.SR + counts.SSR;
    expect(total).toBe(5000);
    // With pity, SSR effective rate is around 4.5%..7%, SR around 16%..23%
    expect(counts.SSR / total).toBeGreaterThan(0.03);
    expect(counts.SSR / total).toBeLessThan(0.1);
    expect(counts.SR / total).toBeGreaterThan(0.12);
    expect(counts.N / total).toBeGreaterThan(0.4);
  });

  it('converts duplicates into Wax Seals, supports redemption, and validates equipment slots', () => {
    // Force two identical SSR wardrobe pulls by owning all but one SSR first
    let state = TreasureStateSchema.parse({
      spendableKeystrokes: 500,
      wardrobePitySinceSsr: 39,
      collection: {
        head_star_crown: 1,
        desk_gramophone: 1,
        aura_stardust: 1,
      },
    });
    const dupRes = rollWardrobeGachaBatch(state, 1, () => 0.1);
    expect(dupRes.outcomes[0]!.rarity).toBe('SSR');
    expect(dupRes.outcomes[0]!.isNew).toBe(false);
    expect(dupRes.outcomes[0]!.waxSealsGained).toBe(DUPLICATE_WAX_SEALS_BY_RARITY.SSR);
    state = dupRes.state;
    expect(state.waxSeals).toBe(20);

    // Redeem an unowned R item (cost 8 seals)
    state = redeemTreasureItem(state, 'head_press_card');
    expect(state.collection.head_press_card).toBe(1);
    expect(state.waxSeals).toBe(20 - REDEEM_COST_BY_RARITY.R);

    // Reject duplicate redemption & insufficient seals
    expect(() => redeemTreasureItem(state, 'head_press_card')).toThrow(/无需重复兑换/);
    expect(() => redeemTreasureItem(state, 'stamp_golden_quill')).toThrow(/火漆印不足/);

    // Equip owned head item and reject wrong slot or unowned item
    state = equipTreasureItem(state, 'head', 'head_press_card');
    expect(state.equipped.head).toBe('head_press_card');
    expect(() => equipTreasureItem(state, 'desk', 'head_press_card')).toThrow(/不属于当前穿戴槽位/);
    expect(() => equipTreasureItem(state, 'head', 'head_duckling')).toThrow(/尚未解锁/);
    state = equipTreasureItem(state, 'head', null);
    expect(state.equipped.head).toBeNull();
  });

  it('applies daily fortune buffs and enforces 45s typing serendipity cooldown', () => {
    const day1 = new Date('2026-12-04T09:00:00Z');
    const day2 = new Date('2026-12-05T09:00:00Z');
    const base = createInitialTreasureState(0);

    // Pick slip_02 (wardrobe_discount) deterministically
    const f1 = rollDailyFortune(base, () => 0.15, day1);
    expect(f1.alreadyDrawnToday).toBe(false);
    expect(f1.fortune.buffKind).toBe('wardrobe_discount');
    expect(getEffectiveWardrobeDrawCost(1, f1.state, day1)).toBe(85);
    expect(getEffectiveWardrobeDrawCost(5, f1.state, day1)).toBe(383);

    // Re-drawing on the same day returns existing slip without side effects
    const f1Again = rollDailyFortune(f1.state, () => 0.01, day1);
    expect(f1Again.alreadyDrawnToday).toBe(true);
    expect(f1Again.fortune.slipId).toBe(f1.fortune.slipId);

    // Next day allows a fresh draw (pick slip_03: stamp_boost)
    const f2 = rollDailyFortune(f1.state, () => 0.3, day2);
    expect(f2.alreadyDrawnToday).toBe(false);
    expect(f2.fortune.buffKind).toBe('stamp_boost');
    expect(getEffectiveStampChargeTarget(150, f2.state, day2)).toBe(128);

    // Serendipity triggers on low rng, then respects 45s cooldown
    const k1 = processTypingKeystroke(base, {
      baseStampTarget: 150,
      enableSerendipity: true,
      personaId: 'gentle_traveler',
      now: day1,
      rng: () => 0.001,
    });
    expect(k1.serendipity).not.toBeNull();
    expect(k1.serendipity!.kind).toBe('points_crit');
    expect(k1.state.spendableKeystrokes).toBe(base.spendableKeystrokes + 1 + 25);

    // 10s later -> blocked by 45s cooldown
    const k2 = processTypingKeystroke(k1.state, {
      baseStampTarget: 150,
      enableSerendipity: true,
      personaId: 'gentle_traveler',
      now: new Date(day1.getTime() + 10_000),
      rng: () => 0.001,
    });
    expect(k2.serendipity).toBeNull();

    // 46s later -> allowed again
    const k3 = processTypingKeystroke(k2.state, {
      baseStampTarget: 150,
      enableSerendipity: true,
      personaId: 'gentle_traveler',
      now: new Date(day1.getTime() + SERENDIPITY_COOLDOWN_MS + 1000),
      rng: () => 0.001,
    });
    expect(k3.serendipity).not.toBeNull();
  });

  it('persists TreasureStore atomically, grants capped retroactive parcels, and recovers corrupted JSON', () => {
    const dir = mkdtempSync(join(tmpdir(), 'paperboy-treasure-store-'));
    const filePath = join(dir, 'treasure_box.json');
    try {
      // Historical 2,000 keystrokes -> 1 welcome + 5 capped retroactive = 6 stamp parcels, 2,000 spendable points
      const s1 = new TreasureStore({
        filePath,
        initialLifetimeKeystrokes: 2000,
        baseStampTarget: 150,
        rng: () => 0.5,
      });
      expect(s1.get().pendingStampParcels).toBe(6);
      expect(s1.get().spendableKeystrokes).toBe(2000);
      s1.openStampParcels(1);
      expect(s1.get().pendingStampParcels).toBe(5);

      // Reload from disk preserves exact state
      const s2 = new TreasureStore({ filePath, initialLifetimeKeystrokes: 0 });
      expect(s2.get().pendingStampParcels).toBe(5);
      expect(s2.get().totalStampParcelsOpened).toBe(1);

      // Corrupted JSON falls back cleanly without crashing
      writeFileSync(filePath, '{corrupted_json', 'utf8');
      const s3 = new TreasureStore({ filePath, initialLifetimeKeystrokes: 300 });
      expect(s3.get().pendingStampParcels).toBe(3); // 1 welcome + 2 retroactive
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates treasure_manifest.json coverage and CLIP_HEAD_ANCHORS for all 26 frog clips', () => {
    const treasureManifestPath = resolve(process.cwd(), 'assets/ui/treasure_manifest.json');
    const treasureManifest = TreasureManifestSchema.parse(
      JSON.parse(readFileSync(treasureManifestPath, 'utf8')),
    );

    expect(treasureManifest.map.ui_parcel).toBeDefined();
    expect(treasureManifest.map.ui_wax_seal).toBeDefined();
    for (const item of TREASURE_CATALOG) {
      expect(treasureManifest.map[item.id], `missing sprite rect for ${item.id}`).toBeDefined();
    }

    const spriteManifestPath = resolve(process.cwd(), 'assets/sprites/default-frog/manifest.json');
    const spriteManifest = SpriteManifestSchema.parse(
      JSON.parse(readFileSync(spriteManifestPath, 'utf8')),
    );
    for (const clipName of Object.keys(spriteManifest.clips)) {
      expect(CLIP_HEAD_ANCHORS[clipName], `missing head anchor for clip ${clipName}`).toBeDefined();
    }
  });
});
