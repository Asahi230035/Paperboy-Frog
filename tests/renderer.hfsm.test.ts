import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TypingStatsStore } from '../src/main/typingStatsStore';
import { UiManifestSchema } from '../src/renderer/bubble/uiAssets';
import { FrogHFSM, getTimeOfDayWeights } from '../src/renderer/pet/hfsm';
import { SpriteManifestSchema } from '../src/renderer/pet/manifest';
import {
  FISHING_LOOT_TABLE,
  isNightTimeHour,
  pickPettingReactionLine,
  PixelTheaterEngine,
} from '../src/renderer/pet/pixelTheater';
import { computeSteppedTileAlpha, TypeTilesAtlasSchema } from '../src/renderer/pet/typeTiles';
import {
  applyTilePrivacyMode,
  isTypingMilestone,
  mapUiohookKeycode,
} from '../src/shared/typingKeys';

const spriteManifestPath = resolve(process.cwd(), 'assets/sprites/default-frog/manifest.json');
const typeTilesPath = resolve(process.cwd(), 'assets/sprites/default-frog/type_tiles.json');
const uiManifestPath = resolve(process.cwd(), 'assets/ui/ui_manifest.json');
const realSpriteManifest = SpriteManifestSchema.parse(
  JSON.parse(readFileSync(spriteManifestPath, 'utf8')),
);

describe('Asset manifests & FrogHFSM', () => {
  it('validates real default-frog manifest.json and ui_manifest.json against Zod schemas', () => {
    expect(realSpriteManifest.cellWidth).toBe(96);
    expect(realSpriteManifest.cellHeight).toBe(96);
    expect(realSpriteManifest.clips.fish_loop?.microEvents).toContain('fish_catch');

    const uiManifest = UiManifestSchema.parse(JSON.parse(readFileSync(uiManifestPath, 'utf8')));
    expect(uiManifest.nineSlice.bubble.slice).toBe(12);
    expect(uiManifest.tails.directions.down).toBe(0);
    expect(uiManifest.icons.map.thinking_leaf).toBeDefined();
  });

  it('plays 3-stage fishing sequence with fish_catch micro-event and smooth fish_exit into hold_paper', () => {
    // Low RNG value triggers micro-event once cooldown & elapsed thresholds are satisfied
    const hfsm = new FrogHFSM({
      manifest: realSpriteManifest,
      rng: () => 0.05,
      getHour: () => 15,
    });

    hfsm.transitionTo('fishing');
    expect(hfsm.getClipName()).toBe('fish_enter');

    // Advance through fish_enter (3 frames @ 4fps = 750ms) -> fish_loop
    for (let i = 0; i < 8; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('fish_loop');

    // Advance enough for fish_loop cycle + micro-event trigger -> fish_catch
    let sawFishCatch = false;
    for (let i = 0; i < 60; i += 1) {
      const res = hfsm.tick(100);
      if (res.clipName === 'fish_catch') {
        sawFishCatch = true;
        break;
      }
    }
    expect(sawFishCatch).toBe(true);

    // Finish fish_catch (4 frames @ 6fps ~ 670ms) -> returns to fish_loop
    for (let i = 0; i < 10; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('fish_loop');

    // Edition becomes ready -> must play fish_exit first before hold_paper!
    hfsm.setPendingPaper(true);
    expect(hfsm.getClipName()).toBe('fish_exit');

    // Advance through fish_exit (2 frames @ 4fps = 500ms) -> hold_paper
    for (let i = 0; i < 6; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('hold_paper');
    expect(hfsm.getActivity()).toBe('hold_paper');
  });

  it('handles drag_dangle interrupt and restores hold_paper or plays deliver_gift on claim', () => {
    const hfsm = new FrogHFSM({
      manifest: realSpriteManifest,
      rng: () => 0.5,
      getHour: () => 10,
    });

    hfsm.setPendingPaper(true);
    expect(hfsm.getClipName()).toBe('hold_paper');

    // Dragging interrupts immediately into drag_dangle
    hfsm.startDrag();
    expect(hfsm.getClipName()).toBe('drag_dangle');

    // Releasing drag returns to hold_paper while edition is still pending
    hfsm.endDrag();
    expect(hfsm.getClipName()).toBe('hold_paper');

    // Clicking while holding paper triggers deliver_gift + confetti particles, then returns to idle_breathe
    hfsm.triggerClickReaction();
    expect(hfsm.getClipName()).toBe('deliver_gift');
    const firstTick = hfsm.tick(16);
    expect(firstTick.spawnDeliveryParticles).toBe(true);

    // Finish 6 frames @ 5fps = 1200ms
    for (let i = 0; i < 14; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('idle_breathe');
    expect(hfsm.hasPendingPaper()).toBe(false);
  });

  it('adjusts activity weights by time of day and keeps each table normalized to 100', () => {
    const night = getTimeOfDayWeights(23);
    const morning = getTimeOfDayWeights(9);
    const afternoon = getTimeOfDayWeights(15);

    const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);
    expect(sum(night)).toBe(100);
    expect(sum(morning)).toBe(100);
    expect(sum(afternoon)).toBe(100);

    expect(night.nap).toBeGreaterThan(morning.nap);
    expect(morning.read_paper).toBeGreaterThan(night.read_paper);
    expect(afternoon.fishing).toBeGreaterThan(night.fishing);
    expect(morning.idle).toBeGreaterThanOrEqual(30);
    expect(afternoon.search_peek).toBeGreaterThan(0);
    expect(afternoon.react_confused).toBeGreaterThan(0);
  });

  it('integrates v1.1.0 sprite clips (react_happy, react_note, react_confused, search_peek)', () => {
    const hfsm = new FrogHFSM({
      manifest: realSpriteManifest,
      rng: () => 0.5,
      getHour: () => 14,
    });

    hfsm.triggerHappyHop();
    expect(hfsm.getClipName()).toBe('react_happy');

    hfsm.triggerTakeNote();
    expect(hfsm.getClipName()).toBe('react_note');

    hfsm.triggerConfused();
    expect(hfsm.getClipName()).toBe('react_confused');

    // Active exploration switches frog to dedicated search_peek lookout loop
    hfsm.setExploring(true);
    expect(hfsm.getClipName()).toBe('search_peek');
    expect(hfsm.isExploring()).toBe(true);

    // Clicking while exploring returns to search_peek after reaction completes
    hfsm.triggerClickReaction();
    expect(hfsm.getClipName()).toBe('react_click');
    for (let i = 0; i < 10; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('search_peek');

    // Ready paper ends exploring and transitions to hold_paper
    hfsm.setPendingPaper(true);
    expect(hfsm.getClipName()).toBe('hold_paper');
    expect(hfsm.isExploring()).toBe(false);
  });

  it('drives nighttime oil-lamp/fireflies, nap Zzz, reading sparkles, fishing loot, and persona petting hearts', () => {
    expect(isNightTimeHour(23)).toBe(true);
    expect(isNightTimeHour(3)).toBe(true);
    expect(isNightTimeHour(6)).toBe(false);
    expect(isNightTimeHour(15)).toBe(false);

    // Nighttime engine enables fireflies & oil lamp
    const nightTheater = new PixelTheaterEngine({
      pivotX: 48,
      pivotY: 88,
      rng: () => 0.25,
      getHour: () => 23,
    });
    const nightSnap = nightTheater.tick(50, 'idle', 'idle_breathe', 'right');
    expect(nightSnap.isNight).toBe(true);
    expect(nightSnap.fireflies.length).toBeGreaterThanOrEqual(2);

    // Nap loop spawns floating Zzz particles
    let sawZzz = false;
    for (let i = 0; i < 10; i += 1) {
      const snap = nightTheater.tick(60, 'nap', 'nap_loop', 'right');
      if (snap.particles.some((p) => p.kind === 'zzz')) {
        sawZzz = true;
        break;
      }
    }
    expect(sawZzz).toBe(true);

    // Fishing catch spawns splash particles + random loot popup + toast message
    const loot = nightTheater.spawnFishingCatchLoot('right');
    expect(FISHING_LOOT_TABLE[loot.kind].toast).toBe(loot.toast);
    const afterLoot = nightTheater.tick(50, 'fishing', 'fish_catch', 'right');
    expect(afterLoot.fishingLoot?.kind).toBe(loot.kind);
    expect(afterLoot.particles.some((p) => p.kind === 'splash')).toBe(true);

    // Petting spawns hearts & persona-specific reaction copy
    nightTheater.spawnPettingHearts();
    const afterPet = nightTheater.tick(50, 'react_happy', 'react_happy', 'right');
    expect(afterPet.particles.some((p) => p.kind === 'heart')).toBe(true);
    expect(pickPettingReactionLine('snarky_editor', '毒舌拾荒老编', () => 0.1)).toContain('老编');
    expect(pickPettingReactionLine('custom_frog', '咖啡蛙', () => 0.5)).toContain('咖啡蛙');

    // Daytime disables fireflies & oil lamp
    const dayTheater = new PixelTheaterEngine({
      pivotX: 48,
      pivotY: 88,
      rng: () => 0.5,
      getHour: () => 14,
    });
    const daySnap = dayTheater.tick(50, 'read_paper', 'read_paper', 'left');
    expect(daySnap.isNight).toBe(false);
    expect(daySnap.fireflies).toHaveLength(0);
  });

  it('validates v1.2.0 typing sheet, type_tiles.json, and full FrogHFSM typing lifecycle', () => {
    expect(realSpriteManifest.sheets.typing).toBe('frog_typing.png');
    expect(realSpriteManifest.clips.type_enter?.frames).toBe(6);
    expect(realSpriteManifest.clips.type_exit?.frames).toBe(6);
    const tilesAtlas = TypeTilesAtlasSchema.parse(JSON.parse(readFileSync(typeTilesPath, 'utf8')));
    expect(tilesAtlas.glyphs.A).toHaveLength(7);
    expect(tilesAtlas.glyphs.ENTER).toHaveLength(7);

    const hfsm = new FrogHFSM({
      manifest: realSpriteManifest,
      rng: () => 0.5,
      getHour: () => 15,
    });
    hfsm.configureTyping({ burstKpm: 240, dozeAfterSec: 20 });

    // Enter typing from fishing_loop -> plays fish_exit first, then type_enter -> type_ready
    hfsm.transitionTo('fishing');
    for (let i = 0; i < 8; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('fish_loop');

    hfsm.setTypingMode(true);
    expect(hfsm.getClipName()).toBe('fish_exit');
    for (let i = 0; i < 6; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('type_enter');
    expect(hfsm.getFacing()).toBe('right');

    // Finish type_enter (6 frames @ 5fps = 1200ms) -> type_ready
    for (let i = 0; i < 13; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('type_ready');

    // Input-driven type_tap frames: L -> 1, R -> 2, space -> 3, then lift -> 0 -> type_ready
    hfsm.onKeystroke({ hand: 'L', kind: 'key', kpm: 120 });
    expect(hfsm.getClipName()).toBe('type_tap');
    expect(hfsm.getFrameIndex()).toBe(1);

    hfsm.onKeystroke({ hand: 'R', kind: 'key', kpm: 130 });
    expect(hfsm.getFrameIndex()).toBe(2);

    hfsm.onKeystroke({ hand: 'R', kind: 'space', kpm: 140 });
    expect(hfsm.getFrameIndex()).toBe(3);

    // After hold (135ms) -> hands up (0), then after release (85ms) -> type_ready
    hfsm.tick(140);
    expect(hfsm.getClipName()).toBe('type_tap');
    expect(hfsm.getFrameIndex()).toBe(0);
    hfsm.tick(90);
    expect(hfsm.getClipName()).toBe('type_ready');

    // High KPM -> type_burst -> decays back to type_ready
    hfsm.onKeystroke({ hand: 'L', kind: 'key', kpm: 300 });
    expect(hfsm.getClipName()).toBe('type_burst');
    for (let i = 0; i < 4; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('type_ready');

    // Enter -> type_return -> returns to type_ready
    hfsm.onKeystroke({ hand: 'R', kind: 'enter', kpm: 150 });
    expect(hfsm.getClipName()).toBe('type_return');
    for (let i = 0; i < 6; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('type_ready');

    // Idle >= 20s -> type_doze; keystroke wakes immediately
    for (let i = 0; i < 105; i += 1) hfsm.tick(200);
    expect(hfsm.getClipName()).toBe('type_doze');
    hfsm.onKeystroke({ hand: 'L', kind: 'key', kpm: 100 });
    expect(hfsm.getClipName()).toBe('type_tap');
    hfsm.tick(150);
    hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('type_ready');

    // Dragging interrupts to drag_dangle and returns straight to type_ready (not type_enter)
    hfsm.startDrag();
    expect(hfsm.getClipName()).toBe('drag_dangle');
    hfsm.endDrag();
    expect(hfsm.getClipName()).toBe('type_ready');

    // Pending edition while typing does NOT interrupt typing posture; clicking claims via type_exit -> deliver_gift
    hfsm.setPendingPaper(true);
    expect(hfsm.getClipName()).toBe('type_ready');
    expect(hfsm.hasPendingPaper()).toBe(true);

    hfsm.triggerClickReaction();
    expect(hfsm.getClipName()).toBe('type_exit');
    // Re-triggering deliver while already playing type_exit must NOT abort the transition
    hfsm.triggerDeliverGift();
    expect(hfsm.getClipName()).toBe('type_exit');
    for (let i = 0; i < 11; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('deliver_gift');
    for (let i = 0; i < 13; i += 1) hfsm.tick(100);
    expect(hfsm.getClipName()).toBe('idle_breathe');
    expect(hfsm.isTypingMode()).toBe(false);
  });

  it('spawns capped movable-type tiles and enforces keycode mapping & privacy modes', () => {
    const theater = new PixelTheaterEngine({
      pivotX: 48,
      pivotY: 88,
      rng: () => 0.4,
      getHour: () => 14,
    });

    for (const ch of ['P', 'A', 'P', 'E', 'R', 'B', 'O', 'Y', 'F', 'R']) {
      theater.spawnTypeTile(ch, 'key', 'right');
    }
    const snap = theater.tick(50, 'typing', 'type_tap', 'right');
    expect(snap.typeTiles.length).toBeLessThanOrEqual(8);

    // Enter spawns golden carriage-bell sparkles + ENTER tile
    theater.spawnTypeTile('ENTER', 'enter', 'right');
    const afterEnter = theater.tick(50, 'typing', 'type_return', 'right');
    expect(afterEnter.particles.some((p) => p.kind === 'sparkle')).toBe(true);
    expect(afterEnter.typeTiles.some((t) => t.kind === 'enter')).toBe(true);

    expect(computeSteppedTileAlpha(0, 1400)).toBe(1);
    expect(computeSteppedTileAlpha(1200, 1400)).toBeLessThan(0.5);

    // Hardware keycode mapping & privacy modes
    const keyA = mapUiohookKeycode(30);
    expect(keyA).toEqual({ hand: 'L', kind: 'key', label: 'A' });
    expect(mapUiohookKeycode(42)).toBeNull(); // Left Shift ignored
    expect(applyTilePrivacyMode(keyA!, 'real')).toBe('A');
    expect(applyTilePrivacyMode(keyA!, 'off')).toBe('');
    expect(applyTilePrivacyMode(keyA!, 'random', () => 0)).toBe('P');

    // Long-term durable TypingStatsStore persistence, cross-day rollover & milestone checks
    const tempDir = mkdtempSync(join(tmpdir(), 'paperboy-typing-stats-'));
    try {
      const statsPath = join(tempDir, 'typing_stats.json');
      const day1 = new Date('2026-11-29T10:00:00');
      const day2 = new Date('2026-11-30T09:00:00');

      const store1 = new TypingStatsStore(statsPath);
      store1.recordKeystroke({ kind: 'key', kpm: 180 }, day1);
      store1.recordKeystroke({ kind: 'enter', kpm: 260 }, day1);
      store1.flush();

      // Reload from disk in a fresh store instance (simulating app restart)
      const store2 = new TypingStatsStore(statsPath);
      const loadedDay1 = store2.get(day1);
      expect(loadedDay1.totalKeystrokes).toBe(2);
      expect(loadedDay1.todayKeystrokes).toBe(2);
      expect(loadedDay1.totalEnters).toBe(1);
      expect(loadedDay1.peakKpm).toBe(260);
      expect(loadedDay1.dailyHistory['2026-11-29']).toBe(2);

      // Next day: totalKeystrokes stays cumulative while todayKeystrokes rolls over
      const onDay2 = store2.recordKeystroke({ kind: 'key', kpm: 150 }, day2);
      expect(onDay2.totalKeystrokes).toBe(3);
      expect(onDay2.todayKeystrokes).toBe(1);
      expect(onDay2.dailyHistory['2026-11-29']).toBe(2);
      expect(onDay2.dailyHistory['2026-11-30']).toBe(1);
      expect(onDay2.peakKpm).toBe(260);

      // Explicit reset clears durable store cleanly
      const cleared = store2.reset(day2);
      expect(cleared.totalKeystrokes).toBe(0);
      expect(cleared.todayKeystrokes).toBe(0);
      expect(Object.keys(cleared.dailyHistory)).toHaveLength(0);

      expect(isTypingMilestone(100)).toBe(true);
      expect(isTypingMilestone(500)).toBe(true);
      expect(isTypingMilestone(1000)).toBe(true);
      expect(isTypingMilestone(5000)).toBe(true);
      expect(isTypingMilestone(10000)).toBe(true);
      expect(isTypingMilestone(101)).toBe(false);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
