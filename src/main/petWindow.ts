import { BrowserWindow, screen } from 'electron';
import type { PetPlacementInfo, ScreenRect } from '@shared/types';
import { resolvePreloadPath, resolveRendererHtmlPath } from './paths';
import {
  buildPetPlacementInfo,
  computeDefaultPetPosition,
  PET_FROG_DEFAULT_TOP,
  PET_WINDOW_HEIGHT,
  PET_WINDOW_WIDTH,
  resolvePetWindowPosition,
} from './petBounds';

export class PetWindowController {
  private win: BrowserWindow | null = null;
  private ignoreMouse = true;
  private frogTop = PET_FROG_DEFAULT_TOP;

  private getAllWorkAreas(): ScreenRect[] {
    return screen.getAllDisplays().map((d) => d.workArea);
  }

  createOrShow(): BrowserWindow {
    if (this.win && !this.win.isDestroyed()) {
      this.win.showInactive();
      return this.win;
    }

    const primaryArea = screen.getPrimaryDisplay().workArea;
    const initial = computeDefaultPetPosition(primaryArea);

    const win = new BrowserWindow({
      width: PET_WINDOW_WIDTH,
      height: PET_WINDOW_HEIGHT,
      x: initial.x,
      y: initial.y,
      transparent: true,
      frame: false,
      alwaysOnTop: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      backgroundColor: '#00000000',
      show: false,
      webPreferences: {
        preload: resolvePreloadPath(),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });

    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => {
      event.preventDefault();
    });

    if (process.platform === 'darwin') {
      win.setAlwaysOnTop(true, 'floating');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } else {
      win.setAlwaysOnTop(true, 'screen-saver');
    }

    // Start click-through so transparent areas never block desktop apps
    this.ignoreMouse = true;
    win.setIgnoreMouseEvents(true, { forward: true });

    win.once('ready-to-show', () => {
      win.showInactive();
    });

    win.on('closed', () => {
      if (this.win === win) {
        this.win = null;
      }
    });

    const devUrl = process.env.ELECTRON_RENDERER_URL;
    if (devUrl) {
      const url = new URL(devUrl);
      url.searchParams.set('view', 'pet');
      void win.loadURL(url.toString());
    } else {
      void win.loadFile(resolveRendererHtmlPath(), { query: { view: 'pet' } });
    }

    this.win = win;
    return win;
  }

  getWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  setIgnoreMouse(ignore: boolean): void {
    const win = this.getWindow();
    if (!win || this.ignoreMouse === ignore) return;
    this.ignoreMouse = ignore;
    win.setIgnoreMouseEvents(ignore, { forward: true });
  }

  moveBy(dx: number, dy: number, clampToWorkArea = true): PetPlacementInfo {
    const win = this.createOrShow();
    const current = win.getBounds();
    const workAreas = this.getAllWorkAreas();
    const rawX = current.x + dx;
    const rawFrogTopOnScreen = current.y + this.frogTop + dy;

    if (clampToWorkArea) {
      const resolved = resolvePetWindowPosition(
        rawX,
        rawFrogTopOnScreen,
        workAreas,
        current.width,
        current.height,
      );
      this.frogTop = resolved.frogTop;
      if (resolved.x !== current.x || resolved.y !== current.y) {
        win.setPosition(resolved.x, resolved.y, false);
      }
    } else {
      win.setPosition(Math.round(rawX), Math.round(current.y + dy), false);
    }

    return this.getPlacement();
  }

  resetPosition(): PetPlacementInfo {
    const win = this.createOrShow();
    const primaryArea = screen.getPrimaryDisplay().workArea;
    const initial = computeDefaultPetPosition(primaryArea);
    this.frogTop = PET_FROG_DEFAULT_TOP;
    win.setPosition(initial.x, initial.y, false);
    win.showInactive();
    return this.getPlacement();
  }

  getPlacement(): PetPlacementInfo {
    const win = this.createOrShow();
    const bounds = win.getBounds();
    return buildPetPlacementInfo(bounds, this.getAllWorkAreas(), this.frogTop);
  }

  toggleVisibility(): boolean {
    const win = this.getWindow();
    if (!win) {
      this.createOrShow();
      return true;
    }
    if (win.isVisible()) {
      win.hide();
      return false;
    }
    win.showInactive();
    return true;
  }
}
