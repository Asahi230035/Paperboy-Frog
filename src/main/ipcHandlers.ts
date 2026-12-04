import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, dialog, ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import {
  AppSettingsPatchSchema,
  ChatResetInputSchema,
  ChatTurnInputSchema,
  EditionClaimInputSchema,
  EditionOpenInputSchema,
  EditionSampleInputSchema,
  ExploreTaskCreateSchema,
  FeedbackSubmitInputSchema,
  IPC_CHANNELS,
  MemoryCreateInputSchema,
  MemoryDeleteInputSchema,
  MemoryUpdateInputSchema,
  PersonaDeleteCustomInputSchema,
  PersonaSaveCustomInputSchema,
  PetIgnoreMouseInputSchema,
  PetModeSetInputSchema,
  PetMoveInputSchema,
  SecretPayloadSchema,
  SettingsOpenInputSchema,
  TaskIdInputSchema,
  TreasureEquipInputSchema,
  TreasureOpenParcelInputSchema,
  TreasureRedeemInputSchema,
  TreasureRollWardrobeInputSchema,
  type SettingsTabId,
} from '@shared/index';
import {
  buildEditionFileName,
  deliverPdfAtomically,
  resolveAllowedEditionPdfPath,
} from './fileDelivery';
import { resolveRendererHtmlPath } from './paths';
import type { PetWindowController } from './petWindow';
import type { SecretStore } from './secretStore';
import type { SettingsStore } from './settingsStore';
import type { TreasureStore } from './treasureStore';
import type { TypingMonitor } from './typingMonitor';
import type { TypingStatsStore } from './typingStatsStore';
import type { WorkerManager } from './workerManager';

export interface IpcDependencies {
  workerManager: WorkerManager;
  secretStore: SecretStore;
  settingsStore: SettingsStore;
  petWindow: PetWindowController;
  typingMonitor: TypingMonitor;
  typingStatsStore: TypingStatsStore;
  treasureStore: TreasureStore;
  onTypingStatsChanged?: () => void;
  onPendingEditionsChanged?: (hasPending: boolean) => void;
  onAudioMutedChanged?: (muted: boolean) => void;
  openSettingsWindow: (initialTab?: SettingsTabId) => void;
  quitApp: () => void;
}

function isTrustedSenderFrame(event: IpcMainInvokeEvent): boolean {
  const frameUrl = event.senderFrame?.url;
  if (!frameUrl) return false;
  let parsed: URL;
  try {
    parsed = new URL(frameUrl);
  } catch {
    return false;
  }

  const devUrl = process.env.ELECTRON_RENDERER_URL;
  if (devUrl) {
    try {
      return parsed.origin === new URL(devUrl).origin;
    } catch {
      return false;
    }
  }

  if (parsed.protocol !== 'file:') return false;
  return parsed.pathname === pathToFileURL(resolveRendererHtmlPath()).pathname;
}

function handleTrustedIpc(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown> | unknown,
): void {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrustedSenderFrame(event)) {
      throw new Error(`Rejected IPC call from untrusted frame on channel "${channel}"`);
    }
    return listener(event, ...args);
  });
}

export function registerIpcHandlers(deps: IpcDependencies): void {
  const {
    workerManager,
    secretStore,
    settingsStore,
    petWindow,
    typingMonitor,
    typingStatsStore,
    treasureStore,
    onTypingStatsChanged,
    onPendingEditionsChanged,
    onAudioMutedChanged,
    openSettingsWindow,
    quitApp,
  } = deps;

  const getAllowedPdfRoots = (): string[] => {
    const settings = settingsStore.get();
    return [
      settings.deliveryDir || join(app.getPath('desktop'), 'PaperboyFrog_Issues'),
      join(app.getPath('userData'), 'staged_editions'),
    ];
  };

  handleTrustedIpc(IPC_CHANNELS.ENGINE_HEALTH, async () => {
    return workerManager.getHealth();
  });

  handleTrustedIpc(IPC_CHANNELS.ENGINE_RESTART, async () => {
    return workerManager.restart();
  });

  handleTrustedIpc(IPC_CHANNELS.SETTINGS_GET, async () => {
    return settingsStore.get();
  });

  handleTrustedIpc(IPC_CHANNELS.SETTINGS_UPDATE, async (_event, rawPatch) => {
    const patch = AppSettingsPatchSchema.parse(rawPatch);
    const updated = settingsStore.update(patch);
    onAudioMutedChanged?.(updated.audio.muted || !updated.audio.enabled);
    await workerManager.syncSecretsToWorker().catch(() => undefined);
    return updated;
  });

  handleTrustedIpc(IPC_CHANNELS.SETTINGS_PICK_DELIVERY_DIR, async () => {
    const current = settingsStore.get().deliveryDir;
    const picked = await dialog.showOpenDialog({
      title: '选择刊物 PDF 桌面交付文件夹',
      defaultPath: current && existsSync(current) ? current : app.getPath('desktop'),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { cancelled: true };
    }
    return { cancelled: false, path: picked.filePaths[0] };
  });

  handleTrustedIpc(IPC_CHANNELS.SECRETS_STATUS, async () => {
    return secretStore.getStatus();
  });

  handleTrustedIpc(IPC_CHANNELS.SECRETS_SET, async (_event, rawPayload) => {
    const payload = SecretPayloadSchema.parse(rawPayload);
    const status = secretStore.setSecrets(payload);
    await workerManager.syncSecretsToWorker().catch(() => undefined);
    return status;
  });

  handleTrustedIpc(IPC_CHANNELS.SECRETS_CLEAR, async () => {
    const status = secretStore.clearSecrets();
    await workerManager.syncSecretsToWorker().catch(() => undefined);
    return status;
  });

  handleTrustedIpc(IPC_CHANNELS.LLM_TEST, async () => {
    return workerManager.invoke('llm:test', undefined);
  });

  handleTrustedIpc(IPC_CHANNELS.CHAT_TURN, async (_event, rawInput) => {
    const input = ChatTurnInputSchema.parse(rawInput);
    return workerManager.invoke('chat:turn', input);
  });

  handleTrustedIpc(IPC_CHANNELS.CHAT_RESET, async (_event, rawInput) => {
    const input = ChatResetInputSchema.parse(rawInput ?? {});
    return workerManager.invoke('chat:reset', input);
  });

  handleTrustedIpc(IPC_CHANNELS.TASK_LIST, async () => {
    return workerManager.invoke('task:list', undefined);
  });

  handleTrustedIpc(IPC_CHANNELS.TASK_CREATE, async (_event, rawInput) => {
    const input = ExploreTaskCreateSchema.parse(rawInput);
    return workerManager.invoke('task:create', input);
  });

  handleTrustedIpc(IPC_CHANNELS.TASK_CANCEL, async (_event, rawInput) => {
    const input = TaskIdInputSchema.parse(rawInput);
    return workerManager.invoke('task:cancel', input);
  });

  handleTrustedIpc(IPC_CHANNELS.TASK_RUN_NOW, async (_event, rawInput) => {
    const input = TaskIdInputSchema.parse(rawInput);
    return workerManager.invoke('task:run-now', input);
  });

  handleTrustedIpc(IPC_CHANNELS.TASK_RETRY, async (_event, rawInput) => {
    const input = TaskIdInputSchema.parse(rawInput);
    return workerManager.invoke('task:retry', input);
  });

  handleTrustedIpc(IPC_CHANNELS.EDITION_LIST, async () => {
    return workerManager.invoke('edition:list', undefined);
  });

  handleTrustedIpc(IPC_CHANNELS.EDITION_PENDING, async () => {
    return workerManager.invoke('edition:pending', undefined);
  });

  handleTrustedIpc(IPC_CHANNELS.EDITION_SAMPLE, async (_event, rawInput) => {
    const input = EditionSampleInputSchema.parse(rawInput);
    return workerManager.invoke('edition:sample', input);
  });

  handleTrustedIpc(IPC_CHANNELS.EDITION_OPEN_FILE, async (_event, rawInput) => {
    const input = EditionOpenInputSchema.parse(rawInput);
    const target = await workerManager.invoke('edition:get', { editionId: input.editionId });
    const safePdfPath = resolveAllowedEditionPdfPath(target?.pdfPath, getAllowedPdfRoots());
    if (!safePdfPath) {
      return { opened: false, path: '' };
    }

    const openErr = await shell.openPath(safePdfPath);
    return { opened: openErr === '', path: safePdfPath };
  });

  handleTrustedIpc(IPC_CHANNELS.EDITION_REVEAL_FILE, async (_event, rawInput) => {
    const input = EditionOpenInputSchema.parse(rawInput);
    const target = await workerManager.invoke('edition:get', { editionId: input.editionId });
    const safePdfPath = resolveAllowedEditionPdfPath(target?.pdfPath, getAllowedPdfRoots());
    if (!safePdfPath) {
      return { opened: false, path: '' };
    }

    shell.showItemInFolder(safePdfPath);
    return { opened: true, path: safePdfPath };
  });

  handleTrustedIpc(IPC_CHANNELS.EDITION_RETRY, async (_event, rawInput) => {
    const input = EditionClaimInputSchema.parse(rawInput);
    return workerManager.invoke('edition:retry', input);
  });

  handleTrustedIpc(IPC_CHANNELS.EDITION_CLAIM, async (_event, rawInput) => {
    const input = EditionClaimInputSchema.parse(rawInput);
    const target = await workerManager.invoke('edition:get', { editionId: input.editionId });
    if (!target) {
      throw new Error(`找不到对应期数：${input.editionId}`);
    }

    const settings = settingsStore.get();
    const allowedRoots = getAllowedPdfRoots();
    let deliveredPath = '';

    if (target.status === 'ready_to_claim') {
      const safeStagedPath = resolveAllowedEditionPdfPath(target.pdfPath, allowedRoots);
      if (!safeStagedPath) {
        throw new Error('暂存的 PDF 文件已丢失或路径异常，请在手账中重新试印或生成。');
      }
      const targetDir = settings.deliveryDir || join(app.getPath('desktop'), 'PaperboyFrog_Issues');
      const dateStr = target.createdAt.slice(0, 10);
      const fileName = buildEditionFileName(dateStr, target.issueNo, target.title);
      const pdfBytes = readFileSync(safeStagedPath);
      deliveredPath = deliverPdfAtomically(targetDir, fileName, pdfBytes);
    } else {
      deliveredPath = resolveAllowedEditionPdfPath(target.pdfPath, allowedRoots) ?? '';
    }

    const result = await workerManager.invoke('edition:claim', {
      editionId: input.editionId,
      deliveredPath,
    });

    let opened = false;
    const safeDeliveredPath = resolveAllowedEditionPdfPath(deliveredPath, allowedRoots);
    if (settings.autoOpenPdf && safeDeliveredPath) {
      const openErr = await shell.openPath(safeDeliveredPath);
      opened = openErr === '';
    }

    const remaining = await workerManager.invoke('edition:pending', undefined).catch(() => []);
    onPendingEditionsChanged?.(remaining.length > 0);

    return {
      ...result,
      deliveredPath: safeDeliveredPath ?? deliveredPath,
      opened,
    };
  });

  handleTrustedIpc(IPC_CHANNELS.FEEDBACK_SUBMIT, async (_event, rawInput) => {
    const input = FeedbackSubmitInputSchema.parse(rawInput);
    return workerManager.invoke('feedback:submit', input);
  });

  handleTrustedIpc(IPC_CHANNELS.MEMORY_LIST, async () => {
    return workerManager.invoke('memory:list', undefined);
  });

  handleTrustedIpc(IPC_CHANNELS.MEMORY_CREATE, async (_event, rawInput) => {
    const input = MemoryCreateInputSchema.parse(rawInput);
    return workerManager.invoke('memory:create', input);
  });

  handleTrustedIpc(IPC_CHANNELS.MEMORY_UPDATE, async (_event, rawInput) => {
    const input = MemoryUpdateInputSchema.parse(rawInput);
    return workerManager.invoke('memory:update', input);
  });

  handleTrustedIpc(IPC_CHANNELS.MEMORY_DELETE, async (_event, rawInput) => {
    const input = MemoryDeleteInputSchema.parse(rawInput);
    return workerManager.invoke('memory:delete', input);
  });

  handleTrustedIpc(IPC_CHANNELS.PERSONA_LIST, async () => {
    return workerManager.invoke('persona:list', undefined);
  });

  handleTrustedIpc(IPC_CHANNELS.PERSONA_GET_ACTIVE, async () => {
    return workerManager.invoke('persona:get-active', undefined);
  });

  handleTrustedIpc(IPC_CHANNELS.PERSONA_SAVE_CUSTOM, async (_event, rawInput) => {
    const input = PersonaSaveCustomInputSchema.parse(rawInput);
    return workerManager.invoke('persona:save-custom', input);
  });

  handleTrustedIpc(IPC_CHANNELS.PERSONA_DELETE_CUSTOM, async (_event, rawInput) => {
    const input = PersonaDeleteCustomInputSchema.parse(rawInput);
    const result = await workerManager.invoke('persona:delete-custom', input);
    if (result.deleted && settingsStore.get().personaId !== result.activePersonaId) {
      settingsStore.update({ personaId: result.activePersonaId });
      await workerManager.syncSecretsToWorker().catch(() => undefined);
    }
    return result;
  });

  handleTrustedIpc(IPC_CHANNELS.PERSONA_IMPORT_FILE, async () => {
    const picked = await dialog.showOpenDialog({
      title: '导入自定义性格包 (.yaml)',
      properties: ['openFile'],
      filters: [{ name: 'YAML 性格配置文件', extensions: ['yaml', 'yml'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { cancelled: true };
    }
    const filePath = picked.filePaths[0]!;
    const stats = statSync(filePath);
    if (stats.size > 50 * 1024) {
      throw new Error('性格 YAML 文件过大（上限 50KB）。');
    }
    const yamlText = readFileSync(filePath, 'utf8');
    const persona = await workerManager.invoke('persona:save-custom', { yamlText });
    return { cancelled: false, persona };
  });

  handleTrustedIpc(IPC_CHANNELS.PERSONA_OPEN_DIR, async () => {
    const customDir = join(app.getPath('userData'), 'personas');
    mkdirSync(customDir, { recursive: true });
    const err = await shell.openPath(customDir);
    return { opened: err === '', path: customDir };
  });

  handleTrustedIpc(IPC_CHANNELS.PET_SET_IGNORE_MOUSE, async (_event, rawInput) => {
    const input = PetIgnoreMouseInputSchema.parse(rawInput);
    petWindow.setIgnoreMouse(input.ignore);
  });

  handleTrustedIpc(IPC_CHANNELS.PET_MOVE_BY, async (_event, rawInput) => {
    const input = PetMoveInputSchema.parse(rawInput);
    return petWindow.moveBy(input.dx, input.dy, input.clampToWorkArea);
  });

  handleTrustedIpc(IPC_CHANNELS.PET_GET_PLACEMENT, async () => {
    return petWindow.getPlacement();
  });

  handleTrustedIpc(IPC_CHANNELS.PET_RESET_POSITION, async () => {
    return petWindow.resetPosition();
  });

  handleTrustedIpc(IPC_CHANNELS.PET_GET_MODE, async () => {
    return typingMonitor.getStatus();
  });

  handleTrustedIpc(IPC_CHANNELS.PET_SET_MODE, async (_event, rawInput) => {
    const input = PetModeSetInputSchema.parse(rawInput);
    return typingMonitor.setMode(input.mode, input.promptAccessibility);
  });

  handleTrustedIpc(IPC_CHANNELS.PET_OPEN_ACCESSIBILITY, async () => {
    return typingMonitor.openAccessibilitySettings();
  });

  handleTrustedIpc(IPC_CHANNELS.PET_GET_TYPING_STATS, async () => {
    return typingStatsStore.get();
  });

  handleTrustedIpc(IPC_CHANNELS.PET_RESET_TYPING_STATS, async () => {
    const reset = typingStatsStore.reset();
    onTypingStatsChanged?.();
    return reset;
  });

  handleTrustedIpc(IPC_CHANNELS.TREASURE_GET_STATE, async () => {
    return treasureStore.get();
  });

  handleTrustedIpc(IPC_CHANNELS.TREASURE_OPEN_STAMP_PARCEL, async (_event, rawInput) => {
    const input = TreasureOpenParcelInputSchema.parse(rawInput ?? {});
    return treasureStore.openStampParcels(input.count);
  });

  handleTrustedIpc(IPC_CHANNELS.TREASURE_ROLL_WARDROBE, async (_event, rawInput) => {
    const input = TreasureRollWardrobeInputSchema.parse(rawInput ?? {});
    return treasureStore.rollWardrobe(input.count);
  });

  handleTrustedIpc(IPC_CHANNELS.TREASURE_EQUIP, async (_event, rawInput) => {
    const input = TreasureEquipInputSchema.parse(rawInput);
    return treasureStore.equip(input.slot, input.itemId);
  });

  handleTrustedIpc(IPC_CHANNELS.TREASURE_REDEEM, async (_event, rawInput) => {
    const input = TreasureRedeemInputSchema.parse(rawInput);
    return treasureStore.redeem(input.itemId);
  });

  handleTrustedIpc(IPC_CHANNELS.TREASURE_DRAW_FORTUNE, async () => {
    return treasureStore.drawDailyFortune();
  });

  handleTrustedIpc(IPC_CHANNELS.TREASURE_RESET, async () => {
    return treasureStore.reset(settingsStore.get().typing.stampChargeTarget);
  });

  handleTrustedIpc(IPC_CHANNELS.WINDOW_OPEN_SETTINGS, async (_event, rawInput) => {
    const input = SettingsOpenInputSchema.parse(rawInput ?? {});
    openSettingsWindow(input.tab);
  });

  handleTrustedIpc(IPC_CHANNELS.APP_QUIT, async () => {
    quitApp();
  });
}
