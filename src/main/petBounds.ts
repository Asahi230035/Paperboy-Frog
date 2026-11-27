import type { BubbleDirection, PetPlacementInfo, ScreenRect } from '@shared/types';

/**
 * Transparent pet overlay stage dimensions.
 * Frog sprite (96x96 @ 2x = 192x192) sits anchored near bottom-center by default,
 * and smoothly slides upward inside the stage when dragged into the upper half of the screen
 * so macOS AppKit's menu-bar constraint (window.y >= workArea.y) never traps the frog mid-screen.
 */
export const PET_WINDOW_WIDTH = 820;
export const PET_WINDOW_HEIGHT = 620;
export const PET_FROG_CENTER_X = PET_WINDOW_WIDTH / 2;
export const PET_FROG_BOTTOM_MARGIN = 24;
export const PET_FROG_RENDER_SIZE = 192;
export const PET_FROG_DEFAULT_TOP =
  PET_WINDOW_HEIGHT - PET_FROG_BOTTOM_MARGIN - PET_FROG_RENDER_SIZE;

export function findContainingWorkArea(
  pointX: number,
  pointY: number,
  workAreas: ScreenRect[],
): ScreenRect {
  const first = workAreas[0] ?? { x: 0, y: 0, width: 1440, height: 900 };
  for (const area of workAreas) {
    if (
      pointX >= area.x &&
      pointX <= area.x + area.width &&
      pointY >= area.y &&
      pointY <= area.y + area.height
    ) {
      return area;
    }
  }

  // Pick nearest display by center distance
  let best = first;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const area of workAreas) {
    const cx = area.x + area.width / 2;
    const cy = area.y + area.height / 2;
    const dist = Math.hypot(pointX - cx, pointY - cy);
    if (dist < bestDist) {
      bestDist = dist;
      best = area;
    }
  }
  return best;
}

/**
 * Resolves window coordinates (x, y) AND internal frog vertical offset (frogTop) so:
 * 1. The frog can be freely dragged from the very top edge (menu bar) to the very bottom (Dock).
 * 2. Window top (y) NEVER violates macOS AppKit's `y >= workArea.y` constraint.
 * 3. When the frog sits in the upper half of the display, `frogTop` slides smoothly from
 *    `defaultFrogTop` (404px) toward `0px` inside the 620px stage, leaving space below for bubbles.
 */
export function resolvePetWindowPosition(
  targetWinX: number,
  targetFrogTopOnScreen: number,
  workAreas: ScreenRect[],
  winWidth = PET_WINDOW_WIDTH,
  winHeight = PET_WINDOW_HEIGHT,
): { x: number; y: number; frogTop: number; workArea: ScreenRect } {
  const defaultFrogTop = Math.max(0, winHeight - PET_FROG_BOTTOM_MARGIN - PET_FROG_RENDER_SIZE);
  const frogAnchorX = targetWinX + winWidth / 2;
  const frogAnchorY = targetFrogTopOnScreen + PET_FROG_RENDER_SIZE / 2;
  const workArea = findContainingWorkArea(frogAnchorX, frogAnchorY, workAreas);

  const frogHalfW = 56;
  const minX = workArea.x - (winWidth / 2 - frogHalfW);
  const maxX = workArea.x + workArea.width - (winWidth / 2 + frogHalfW);
  const clampedX = Math.round(Math.min(Math.max(targetWinX, minX), maxX));

  // Clamp the frog's actual on-screen top from right under the menu bar down to the bottom edge
  const minFrogTopOnScreen = workArea.y;
  const maxFrogTopOnScreen = workArea.y + workArea.height - PET_FROG_RENDER_SIZE + 12;
  const clampedFrogTopOnScreen = Math.round(
    Math.min(Math.max(targetFrogTopOnScreen, minFrogTopOnScreen), maxFrogTopOnScreen),
  );

  // Keep window.y >= workArea.y so macOS never clamps/blocks upward dragging;
  // absorb the remaining upward travel cleanly into `frogTop` inside the transparent stage.
  const idealWinY = clampedFrogTopOnScreen - defaultFrogTop;
  const maxWinY = workArea.y + workArea.height - (winHeight - PET_FROG_BOTTOM_MARGIN);
  const winY = Math.round(Math.min(Math.max(idealWinY, workArea.y), maxWinY));
  const frogTop = Math.round(Math.min(Math.max(clampedFrogTopOnScreen - winY, 0), defaultFrogTop));

  return {
    x: clampedX,
    y: winY,
    frogTop,
    workArea,
  };
}

/**
 * Clamps the pet window so the frog body itself stays comfortably visible inside the target display work area.
 */
export function clampPetWindowPosition(
  targetX: number,
  targetY: number,
  workAreas: ScreenRect[],
  winWidth = PET_WINDOW_WIDTH,
  winHeight = PET_WINDOW_HEIGHT,
  currentFrogTop = winHeight - PET_FROG_BOTTOM_MARGIN - PET_FROG_RENDER_SIZE,
): { x: number; y: number; frogTop: number; workArea: ScreenRect } {
  return resolvePetWindowPosition(
    targetX,
    targetY + currentFrogTop,
    workAreas,
    winWidth,
    winHeight,
  );
}

/**
 * Computes default bottom-right desktop corner placement for the frog.
 */
export function computeDefaultPetPosition(
  primaryWorkArea: ScreenRect,
  winWidth = PET_WINDOW_WIDTH,
  winHeight = PET_WINDOW_HEIGHT,
): { x: number; y: number } {
  const desiredFrogRightEdge = primaryWorkArea.x + primaryWorkArea.width - 36;
  const frogHalfVisual = PET_FROG_RENDER_SIZE / 2;
  const x = Math.round(desiredFrogRightEdge - (winWidth / 2 + frogHalfVisual));
  const y = Math.round(
    Math.max(
      primaryWorkArea.y,
      primaryWorkArea.y + primaryWorkArea.height - winHeight + PET_FROG_BOTTOM_MARGIN - 8,
    ),
  );
  return { x, y };
}

/**
 * Chooses optimal bubble direction relative to the frog so the 9-Slice bubble never clips off-screen
 * or outside the transparent pet stage.
 */
export function computePreferredBubbleSide(
  bounds: ScreenRect,
  workArea: ScreenRect,
  frogTop = Math.max(0, bounds.height - PET_FROG_BOTTOM_MARGIN - PET_FROG_RENDER_SIZE),
): BubbleDirection {
  const frogCenterX = bounds.x + bounds.width / 2;
  const frogTopY = bounds.y + frogTop;

  const spaceAbove = Math.min(frogTop, frogTopY - workArea.y);
  const spaceLeft = frogCenterX - workArea.x;
  const spaceRight = workArea.x + workArea.width - frogCenterX;

  if (spaceAbove >= 340) {
    return 'top';
  }
  if (spaceLeft >= 320 && spaceLeft >= spaceRight) {
    return 'left';
  }
  if (spaceRight >= 320) {
    return 'right';
  }
  return 'bottom';
}

export function buildPetPlacementInfo(
  bounds: ScreenRect,
  workAreas: ScreenRect[],
  frogTop = Math.max(0, bounds.height - PET_FROG_BOTTOM_MARGIN - PET_FROG_RENDER_SIZE),
): PetPlacementInfo {
  const frogCenterX = bounds.x + bounds.width / 2;
  const frogCenterY = bounds.y + frogTop + PET_FROG_RENDER_SIZE / 2;
  const workArea = findContainingWorkArea(frogCenterX, frogCenterY, workAreas);
  return {
    bounds,
    workArea,
    preferredBubbleSide: computePreferredBubbleSide(bounds, workArea, frogTop),
    frogTop,
  };
}
