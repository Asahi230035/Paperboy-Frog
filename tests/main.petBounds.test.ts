import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveSafeAssetPath } from '../src/main/assetProtocol';
import {
  clampPetWindowPosition,
  computeDefaultPetPosition,
  computePreferredBubbleSide,
  PET_FROG_DEFAULT_TOP,
  PET_WINDOW_HEIGHT,
  PET_WINDOW_WIDTH,
  resolvePetWindowPosition,
} from '../src/main/petBounds';

describe('Asset protocol path guard & Pet window bounds', () => {
  const assetsDir = resolve(process.cwd(), 'assets');

  it('resolves valid local assets and rejects path traversal attempts', () => {
    const valid = resolveSafeAssetPath(
      assetsDir,
      'paperboy-asset://local/sprites/default-frog/manifest.json',
    );
    expect(valid).toBe(resolve(assetsDir, 'sprites/default-frog/manifest.json'));

    expect(resolveSafeAssetPath(assetsDir, 'paperboy-asset://local/../../package.json')).toBeNull();
    expect(
      resolveSafeAssetPath(assetsDir, 'https://example.com/sprites/default-frog/manifest.json'),
    ).toBeNull();
    expect(resolveSafeAssetPath(assetsDir, 'paperboy-asset://local/does-not-exist.png')).toBeNull();
  });

  it('clamps pet position within single and dual display work areas', () => {
    const primary = { x: 0, y: 0, width: 1440, height: 900 };
    const secondary = { x: 1440, y: 0, width: 1920, height: 1080 };

    const defaultPos = computeDefaultPetPosition(primary);
    expect(defaultPos.x).toBeGreaterThan(primary.width - PET_WINDOW_WIDTH);
    expect(defaultPos.y).toBeGreaterThan(primary.height - PET_WINDOW_HEIGHT);

    // Dragging way off left edge of primary clamps inside primary
    const clampedLeft = clampPetWindowPosition(-9999, 300, [primary, secondary]);
    expect(clampedLeft.workArea).toEqual(primary);
    expect(clampedLeft.x + PET_WINDOW_WIDTH / 2).toBeGreaterThanOrEqual(50);

    // Dragging onto secondary monitor clamps within secondary monitor
    const clampedRight = clampPetWindowPosition(2200, 400, [primary, secondary]);
    expect(clampedRight.workArea).toEqual(secondary);
    expect(clampedRight.x).toBe(2200);
  });

  it('flips preferred bubble direction cleanly near screen edges', () => {
    const workArea = { x: 0, y: 0, width: 1440, height: 900 };

    // Bottom-right corner: plenty of space above -> 'top'
    expect(
      computePreferredBubbleSide(
        { x: 1000, y: 420, width: PET_WINDOW_WIDTH, height: PET_WINDOW_HEIGHT },
        workArea,
      ),
    ).toBe('top');

    // Top-right corner: frog dragged all the way to top of screen -> window stays at workArea.y, frogTop slides up -> 'left'
    expect(
      computePreferredBubbleSide(
        { x: 1000, y: 0, width: PET_WINDOW_WIDTH, height: PET_WINDOW_HEIGHT },
        workArea,
        12,
      ),
    ).toBe('left');

    // Top-left corner: tight space above and left, plenty right -> 'right'
    expect(
      computePreferredBubbleSide(
        { x: -160, y: 0, width: PET_WINDOW_WIDTH, height: PET_WINDOW_HEIGHT },
        workArea,
        12,
      ),
    ).toBe('right');
  });

  it('allows dragging frog all the way to the macOS top menu bar without negative window.y clamping', () => {
    const macWorkArea = { x: 0, y: 38, width: 1440, height: 862 };

    // Drag frog near the very top (y = 50 on screen, just below menu bar)
    const nearTop = resolvePetWindowPosition(500, 50, [macWorkArea]);
    expect(nearTop.y).toBe(38); // Never violates macOS workArea.y constraint
    expect(nearTop.frogTop).toBe(12); // Frog slides smoothly up inside the 620px stage
    expect(nearTop.y + nearTop.frogTop).toBe(50);

    // Drag frog even higher past menu bar -> clamps frog neatly at workArea.y
    const atTop = resolvePetWindowPosition(500, -100, [macWorkArea]);
    expect(atTop.y).toBe(38);
    expect(atTop.frogTop).toBe(0);

    // Drag frog back down to bottom half -> frogTop returns to default bottom anchor
    const lowerHalf = resolvePetWindowPosition(500, 620, [macWorkArea]);
    expect(lowerHalf.frogTop).toBe(PET_FROG_DEFAULT_TOP);
    expect(lowerHalf.y + lowerHalf.frogTop).toBe(620);
  });
});
