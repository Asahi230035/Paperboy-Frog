import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Menu, Tray, nativeImage } from 'electron';
import type { EngineHealth } from '@shared/types';

export interface TrayControllerOptions {
  assetsDir: string;
  initialAudioMuted?: boolean;
  onTogglePet: () => void;
  onToggleTypingMode: () => void;
  onResetPetPosition: () => void;
  onToggleAudioMute: () => void;
  onToggleHoldPaperPreview: () => void;
  onOpenSettings: () => void;
  onRestartWorker: () => void;
  onQuit: () => void;
}

function loadTrayIcon(assetsDir: string, ready: boolean): Electron.NativeImage {
  const isMac = process.platform === 'darwin';
  const fileName = isMac
    ? ready
      ? 'tray_ready_Template.png'
      : 'tray_idle_Template.png'
    : ready
      ? 'tray_ready.png'
      : 'tray_idle.png';

  const iconPath = join(assetsDir, 'ui', 'tray', fileName);
  if (!existsSync(iconPath)) {
    return nativeImage.createEmpty();
  }

  const image = nativeImage.createFromPath(iconPath);
  if (isMac) {
    image.setTemplateImage(true);
  }
  return image;
}

function formatHealthLabel(health: EngineHealth): string {
  switch (health.status) {
    case 'ready':
      return `后台引擎：运行中 (PID ${health.pid ?? '-'})`;
    case 'starting':
      return '后台引擎：启动中…';
    case 'restarting':
      return `后台引擎：自动重连中 (${health.workerRestarts}/3)…`;
    case 'error':
      return '后台引擎：异常（可点击重启）';
    case 'stopped':
    default:
      return '后台引擎：已停止';
  }
}

export class TrayController {
  private readonly options: TrayControllerOptions;
  private readonly tray: Tray;
  private latestHealth: EngineHealth | null = null;
  private hasReadyEdition = false;
  private audioMuted = false;
  private typingMode = false;

  constructor(options: TrayControllerOptions) {
    this.options = options;
    this.audioMuted = Boolean(options.initialAudioMuted);
    this.tray = new Tray(loadTrayIcon(options.assetsDir, false));
    this.tray.setToolTip('Paperboy Frog（青蛙送报员）');
    this.tray.on('double-click', () => this.options.onOpenSettings());
    this.rebuildMenu();
  }

  updateHealth(health: EngineHealth): void {
    this.latestHealth = health;
    this.tray.setToolTip(`Paperboy Frog — ${formatHealthLabel(health)}`);
    this.rebuildMenu();
  }

  setReadyEdition(hasReady: boolean): void {
    if (this.hasReadyEdition === hasReady) return;
    this.hasReadyEdition = hasReady;
    this.tray.setImage(loadTrayIcon(this.options.assetsDir, hasReady));
    this.rebuildMenu();
  }

  setAudioMuted(muted: boolean): void {
    if (this.audioMuted === muted) return;
    this.audioMuted = muted;
    this.rebuildMenu();
  }

  setTypingMode(active: boolean): void {
    if (this.typingMode === active) return;
    this.typingMode = active;
    this.rebuildMenu();
  }

  destroy(): void {
    this.tray.destroy();
  }

  private rebuildMenu(): void {
    const statusLabel = this.latestHealth
      ? formatHealthLabel(this.latestHealth)
      : '后台引擎：初始化中…';
    const keyLabel = this.latestHealth?.hasLlmApiKey ? 'API 密钥：已加密保存' : 'API 密钥：未配置';

    const menu = Menu.buildFromTemplate([
      { label: 'Paperboy Frog · 青蛙送报员', enabled: false },
      { type: 'separator' },
      { label: statusLabel, enabled: false },
      { label: keyLabel, enabled: false },
      { type: 'separator' },
      {
        label: '显示 / 隐藏桌面小青蛙',
        click: () => this.options.onTogglePet(),
      },
      {
        label: this.typingMode ? '退出打字桌宠模式' : '开启打字桌宠模式',
        click: () => this.options.onToggleTypingMode(),
      },
      {
        label: '重置小青蛙到桌角',
        click: () => this.options.onResetPetPosition(),
      },
      {
        label: this.audioMuted ? '开启像素音效' : '静音像素音效',
        click: () => this.options.onToggleAudioMute(),
      },
      {
        label: this.hasReadyEdition ? '取消抱报待领预览' : '预览抱报待领动画',
        click: () => this.options.onToggleHoldPaperPreview(),
      },
      { type: 'separator' },
      {
        label: '打开报社手账设置',
        click: () => this.options.onOpenSettings(),
      },
      {
        label: '重启后台引擎',
        click: () => this.options.onRestartWorker(),
      },
      { type: 'separator' },
      {
        label: '退出 Paperboy Frog',
        click: () => this.options.onQuit(),
      },
    ]);

    this.tray.setContextMenu(menu);
  }
}
