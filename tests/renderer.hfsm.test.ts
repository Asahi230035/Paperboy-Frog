import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UiManifestSchema } from '../src/renderer/bubble/uiAssets';
import { FrogHFSM, getTimeOfDayWeights } from '../src/renderer/pet/hfsm';
import { SpriteManifestSchema } from '../src/renderer/pet/manifest';
import {
  FISHING_LOOT_TABLE,
  isNightTimeHour,
  pickPettingReactionLine,
  PixelTheaterEngine,
} from '../src/renderer/pet/pixelTheater';

const spriteManifestPath = resolve(process.cwd(), 'assets/sprites/default-frog/manifest.json');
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
});
