import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { app, BrowserWindow, safeStorage } from 'electron';
import {
  IPC_CHANNELS,
  PAPERBOY_PROTOCOL_SCHEME,
  parsePaperboyProtocolUrl,
  type SettingsTabId,
  type WorkerEvent,
} from '@shared/index';
import { mountAssetProtocolHandler, registerAssetProtocolScheme } from './assetProtocol';
import { buildEditionFileName, deliverPdfAtomically } from './fileDelivery';
import { registerIpcHandlers } from './ipcHandlers';
import {
  resolveAssetsDir,
  resolvePreloadPath,
  resolveRendererHtmlPath,
  resolveWorkerEntryPath,
} from './paths';
import { renderHtmlToPdf } from './pdfRenderer';
import { PetWindowController } from './petWindow';
import { SecretStore } from './secretStore';
import { SettingsStore } from './settingsStore';
import { TrayController } from './tray';
import { TreasureStore } from './treasureStore';
import { TypingMonitor } from './typingMonitor';
import { TypingStatsStore } from './typingStatsStore';
import { WorkerManager } from './workerManager';

registerAssetProtocolScheme();

let settingsWindow: BrowserWindow | null = null;
let petWindowController: PetWindowController | null = null;
let trayController: TrayController | null = null;
let typingMonitor: TypingMonitor | null = null;
let typingStatsStore: TypingStatsStore | null = null;
let treasureStore: TreasureStore | null = null;
let workerManager: WorkerManager | null = null;
let isQuitting = false;
let previewHoldPaper = false;
let workerReady = false;
let pdfRenderQueue: Promise<void> = Promise.resolve();
const pendingProtocolUrls: string[] = [];

const coldStartProtocolArg = process.argv.find((arg) =>
  arg.startsWith(`${PAPERBOY_PROTOCOL_SCHEME}://`),
);
if (coldStartProtocolArg) {
  pendingProtocolUrls.push(coldStartProtocolArg);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

function broadcastEvent(event: WorkerEvent): void {
  if (event.type === 'edition.ready_to_render') {
    // Serialize offscreen Chromium printToPDF jobs so concurrent requests never spike RAM
    pdfRenderQueue = pdfRenderQueue
      .then(() => handleRenderEditionEvent(event.payload))
      .catch((err) => console.error('[pdfRenderer] Unhandled render queue error:', err));
    return;
  }
  if (event.type === 'edition.ready_to_claim') {
    trayController?.setReadyEdition(true);
  }
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.EVENT_PUSH, event);
    }
  }
}

async function handleRenderEditionEvent(
  payload: Extract<WorkerEvent, { type: 'edition.ready_to_render' }>['payload'],
): Promise<void> {
  try {
    const { pdfBuffer, qaReport } = await renderHtmlToPdf(payload.html);
    if (!qaReport.passed) {
      console.warn('[pdfRenderer] QA warnings for edition', payload.editionId, qaReport);
    }
    // Stage rendered PDF in app userData first; atomic desktop delivery happens on frog click-to-claim
    const stagingDir = join(app.getPath('userData'), 'staged_editions');
    const dateStr = new Date().toISOString().slice(0, 10);
    const fileName = buildEditionFileName(dateStr, payload.issueNo, payload.title);
    const stagedPath = deliverPdfAtomically(stagingDir, fileName, pdfBuffer);

    let readySummary: Extract<WorkerEvent, { type: 'edition.ready_to_claim' }>['payload'];
    if (workerManager) {
      readySummary = await workerManager.invoke('edition:mark-rendered', {
        editionId: payload.editionId,
        pdfPath: stagedPath,
        qaReportJson: JSON.stringify(qaReport),
      });
    } else {
      readySummary = {
        id: payload.editionId,
        issueNo: payload.issueNo,
        issueType: payload.issueType,
        themeId: payload.themeId,
        title: payload.title,
        status: 'ready_to_claim',
        pdfPath: stagedPath,
        createdAt: new Date().toISOString(),
      };
    }

    broadcastEvent({
      type: 'edition.ready_to_claim',
      payload: readySummary,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[pdfRenderer] Failed to render edition PDF:', error);
    if (workerManager) {
      await workerManager
        .invoke('edition:mark-failed', {
          editionId: payload.editionId,
          errorMessage: message,
        })
        .catch(() => undefined);
    }
    broadcastEvent({
      type: 'pet.react',
      payload: {
        action: 'take_note',
        miniBubbleText: '呱…这期 PDF 印刷机卡纸了一下，可以在手账里重试哦。',
        durationMs: 4200,
      },
    });
  }
}

async function handleProtocolUrl(rawUrl: string): Promise<void> {
  const parsed = parsePaperboyProtocolUrl(rawUrl);
  if (!parsed.ok) {
    console.warn(`[protocol] Rejected invalid URL: ${parsed.error}`);
    return;
  }

  if (!workerManager || !workerReady) {
    pendingProtocolUrls.push(rawUrl);
    return;
  }

  try {
    const result = await workerManager.invoke('feedback:submit', {
      ...parsed.feedback,
      source: 'protocol',
    });
    broadcastEvent({
      type: 'pet.react',
      payload: {
        action: result.reaction,
        miniBubbleText: result.replyText,
        durationMs: 3000,
      },
    });
  } catch (error) {
    console.error('[protocol] Failed to forward feedback to worker:', error);
  }
}

function openSettingsWindow(initialTab?: SettingsTabId): BrowserWindow {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.show();
    settingsWindow.focus();
    if (initialTab) {
      settingsWindow.webContents.send(IPC_CHANNELS.EVENT_PUSH, {
        type: 'settings.navigate',
        payload: { tab: initialTab },
      } satisfies WorkerEvent);
    }
    return settingsWindow;
  }

  const iconPath = join(resolveAssetsDir(), 'ui', 'app_icon_512.png');
  const win = new BrowserWindow({
    width: 860,
    height: 700,
    minWidth: 680,
    minHeight: 540,
    title: 'Paperboy Frog · 报社手账设置',
    backgroundColor: '#FAF5EA',
    icon: existsSync(iconPath) ? iconPath : undefined,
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

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('closed', () => {
    if (settingsWindow === win) {
      settingsWindow = null;
    }
  });

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    const url = new URL(devUrl);
    url.searchParams.set('view', 'settings');
    if (initialTab) {
      url.searchParams.set('tab', initialTab);
    }
    void win.loadURL(url.toString());
  } else {
    const query: Record<string, string> = { view: 'settings' };
    if (initialTab) {
      query.tab = initialTab;
    }
    void win.loadFile(resolveRendererHtmlPath(), { query });
  }

  settingsWindow = win;
  return win;
}

function registerCustomProtocol(): void {
  if (process.defaultApp && process.argv.length >= 2) {
    const entryArg = process.argv[1];
    if (entryArg) {
      app.setAsDefaultProtocolClient(PAPERBOY_PROTOCOL_SCHEME, process.execPath, [
        resolve(entryArg),
      ]);
      return;
    }
  }
  app.setAsDefaultProtocolClient(PAPERBOY_PROTOCOL_SCHEME);
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  void handleProtocolUrl(url);
});

app.on('second-instance', (_event, commandLine) => {
  const protocolArg = commandLine.find((arg) => arg.startsWith(`${PAPERBOY_PROTOCOL_SCHEME}://`));
  if (protocolArg) {
    void handleProtocolUrl(protocolArg);
  } else {
    petWindowController?.createOrShow();
  }
});

app.on('before-quit', (event) => {
  if (isQuitting) return;
  isQuitting = true;
  typingMonitor?.dispose();
  typingMonitor = null;
  typingStatsStore?.flush();
  treasureStore?.flush();
  if (workerManager) {
    event.preventDefault();
    void workerManager
      .shutdown()
      .catch((err) => console.error('[main] Worker shutdown error:', err))
      .finally(() => {
        trayController?.destroy();
        trayController = null;
        app.exit(0);
      });
  }
});

app.on('window-all-closed', () => {
  // Stay resident in system tray until user explicitly chooses Quit.
});

app.on('activate', () => {
  petWindowController?.createOrShow();
});

async function bootstrap(): Promise<void> {
  if (!gotSingleInstanceLock) return;

  await app.whenReady();
  registerCustomProtocol();

  const userDataDir = app.getPath('userData');
  const desktopDir = app.getPath('desktop');
  const assetsDir = resolveAssetsDir();

  mountAssetProtocolHandler(assetsDir);

  const settingsStore = new SettingsStore(
    join(userDataDir, 'settings.json'),
    join(desktopDir, 'PaperboyFrog_Issues'),
  );
  const secretStore = new SecretStore(join(userDataDir, 'secrets.enc.json'), safeStorage);
  petWindowController = new PetWindowController();
  typingStatsStore = new TypingStatsStore(join(userDataDir, 'typing_stats.json'), (stats) => {
    broadcastEvent({
      type: 'pet.typing_stats',
      payload: stats,
    });
  });

  const initialSettingsSnapshot = settingsStore.get();
  treasureStore = new TreasureStore({
    filePath: join(userDataDir, 'treasure_box.json'),
    initialLifetimeKeystrokes: typingStatsStore.get().totalKeystrokes,
    baseStampTarget: initialSettingsSnapshot.typing.stampChargeTarget,
    onChanged: (state) => {
      broadcastEvent({
        type: 'pet.treasure_state',
        payload: state,
      });
    },
  });

  const broadcastTypingStats = () => {
    if (!typingStatsStore) return;
    broadcastEvent({
      type: 'pet.typing_stats',
      payload: typingStatsStore.get(),
    });
  };

  typingMonitor = new TypingMonitor({
    getTileDisplayMode: () => settingsStore.get().typing.tileDisplayMode,
    onKeystroke: (payload) => {
      let enrichedPayload = payload;
      const petWin = petWindowController?.getWindow();

      if (!payload.demo && typingStatsStore) {
        const stats = typingStatsStore.recordKeystroke({
          kind: payload.kind,
          kpm: payload.kpm,
        });
        enrichedPayload = {
          ...payload,
          totalKeystrokes: stats.totalKeystrokes,
          todayKeystrokes: stats.todayKeystrokes,
        };

        if (treasureStore) {
          const curSettings = settingsStore.get();
          const tRes = treasureStore.recordKeystroke({
            baseStampTarget: curSettings.typing.stampChargeTarget,
            enableSerendipity: curSettings.typing.enableSerendipity,
            personaId: curSettings.personaId,
          });
          enrichedPayload = {
            ...enrichedPayload,
            spendableKeystrokes: tRes.state.spendableKeystrokes,
            stampChargeProgress: tRes.state.stampChargeProgress,
            stampChargeTarget: tRes.effectiveStampTarget,
            pendingStampParcels: tRes.state.pendingStampParcels,
          };

          if (tRes.serendipity && petWin && !petWin.isDestroyed()) {
            petWin.webContents.send(IPC_CHANNELS.EVENT_PUSH, {
              type: 'pet.serendipity',
              payload: tRes.serendipity,
            } satisfies WorkerEvent);
          }
        }
      }
      // Privacy: send single keycap visual event ONLY to the pet window, never settings/worker
      if (petWin && !petWin.isDestroyed()) {
        petWin.webContents.send(IPC_CHANNELS.EVENT_PUSH, {
          type: 'pet.typing',
          payload: enrichedPayload,
        } satisfies WorkerEvent);
      }
    },
    onStatusChanged: (status) => {
      if (status.mode === 'companion') {
        typingStatsStore?.flush();
        treasureStore?.flush();
        broadcastTypingStats();
      }
      trayController?.setTypingMode(status.mode === 'typing');
      broadcastEvent({
        type: 'pet.mode',
        payload: status,
      });
    },
  });

  const initialSettings = settingsStore.get();
  trayController = new TrayController({
    assetsDir,
    initialAudioMuted: initialSettings.audio.muted || !initialSettings.audio.enabled,
    onTogglePet: () => {
      petWindowController?.toggleVisibility();
    },
    onToggleTypingMode: () => {
      if (!typingMonitor) return;
      const nextMode = typingMonitor.getMode() === 'typing' ? 'companion' : 'typing';
      void typingMonitor.setMode(nextMode, false);
    },
    onResetPetPosition: () => {
      petWindowController?.resetPosition();
    },
    onToggleAudioMute: () => {
      const current = settingsStore.get().audio;
      const nextMuted = !(current.muted || !current.enabled);
      const updated = settingsStore.update({
        audio: { enabled: true, muted: nextMuted },
      });
      trayController?.setAudioMuted(updated.audio.muted);
      void workerManager?.syncSecretsToWorker().catch(() => undefined);
    },
    onToggleHoldPaperPreview: () => {
      previewHoldPaper = !previewHoldPaper;
      trayController?.setReadyEdition(previewHoldPaper);
      broadcastEvent({
        type: 'pet.react',
        payload: previewHoldPaper
          ? {
              action: 'hold_paper',
              miniBubbleText: '呱！新刊系好红丝带啦，点我就递给你。',
              durationMs: 3200,
            }
          : {
              action: 'deliver_gift',
              miniBubbleText: '报袋送达啦！',
              durationMs: 2600,
            },
      });
    },
    onOpenSettings: () => openSettingsWindow(),
    onRestartWorker: () => {
      void workerManager?.restart().catch((err) => {
        console.error('[tray] Manual worker restart failed:', err);
      });
    },
    onQuit: () => app.quit(),
  });

  workerManager = new WorkerManager({
    workerEntryPath: resolveWorkerEntryPath(),
    appDataDir: userDataDir,
    assetsDir,
    appVersion: app.getVersion(),
    secretStore,
    settingsStore,
    onEvent: broadcastEvent,
    onHealthChange: (health) => {
      workerReady = health.status === 'ready';
      trayController?.updateHealth(health);
      if (workerReady && pendingProtocolUrls.length > 0) {
        for (const url of pendingProtocolUrls.splice(0)) {
          void handleProtocolUrl(url);
        }
      }
    },
  });

  registerIpcHandlers({
    workerManager,
    secretStore,
    settingsStore,
    petWindow: petWindowController,
    typingMonitor,
    typingStatsStore,
    treasureStore,
    onTypingStatsChanged: broadcastTypingStats,
    onPendingEditionsChanged: (hasPending) => trayController?.setReadyEdition(hasPending),
    onAudioMutedChanged: (muted) => trayController?.setAudioMuted(muted),
    openSettingsWindow,
    quitApp: () => app.quit(),
  });

  // Launch the transparent pixel frog pet on the desktop corner
  petWindowController.createOrShow();

  try {
    await workerManager.start();
    workerReady = true;
    const pendingEditions = await workerManager
      .invoke('edition:pending', undefined)
      .catch(() => []);
    if (pendingEditions.length > 0) {
      trayController?.setReadyEdition(true);
    }
  } catch (error) {
    console.error('[main] Initial worker startup failed:', error);
  }

  if (workerReady) {
    for (const url of pendingProtocolUrls.splice(0)) {
      void handleProtocolUrl(url);
    }
  }
}

void bootstrap();
