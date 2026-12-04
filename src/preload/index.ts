import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type PaperboyBridgeApi } from '@shared/ipc';
import type { WorkerEvent } from '@shared/types';

const paperboyApi: PaperboyBridgeApi = {
  getEngineHealth: () => ipcRenderer.invoke(IPC_CHANNELS.ENGINE_HEALTH),
  restartEngine: () => ipcRenderer.invoke(IPC_CHANNELS.ENGINE_RESTART),
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  pickDeliveryDir: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_PICK_DELIVERY_DIR),
  getSecretStatus: () => ipcRenderer.invoke(IPC_CHANNELS.SECRETS_STATUS),
  setSecrets: (payload) => ipcRenderer.invoke(IPC_CHANNELS.SECRETS_SET, payload),
  clearSecrets: () => ipcRenderer.invoke(IPC_CHANNELS.SECRETS_CLEAR),
  testLlmConnection: () => ipcRenderer.invoke(IPC_CHANNELS.LLM_TEST),
  sendChatTurn: (input) => ipcRenderer.invoke(IPC_CHANNELS.CHAT_TURN, input),
  resetChatSession: (input) =>
    ipcRenderer.invoke(IPC_CHANNELS.CHAT_RESET, input ?? { sessionId: 'default' }),
  listTasks: () => ipcRenderer.invoke(IPC_CHANNELS.TASK_LIST),
  createTask: (input) => ipcRenderer.invoke(IPC_CHANNELS.TASK_CREATE, input),
  cancelTask: (input) => ipcRenderer.invoke(IPC_CHANNELS.TASK_CANCEL, input),
  runTaskNow: (input) => ipcRenderer.invoke(IPC_CHANNELS.TASK_RUN_NOW, input),
  retryTask: (input) => ipcRenderer.invoke(IPC_CHANNELS.TASK_RETRY, input),
  listEditions: () => ipcRenderer.invoke(IPC_CHANNELS.EDITION_LIST),
  listPendingEditions: () => ipcRenderer.invoke(IPC_CHANNELS.EDITION_PENDING),
  printSampleEdition: (input) => ipcRenderer.invoke(IPC_CHANNELS.EDITION_SAMPLE, input),
  claimEdition: (input) => ipcRenderer.invoke(IPC_CHANNELS.EDITION_CLAIM, input),
  retryEdition: (input) => ipcRenderer.invoke(IPC_CHANNELS.EDITION_RETRY, input),
  openEditionFile: (input) => ipcRenderer.invoke(IPC_CHANNELS.EDITION_OPEN_FILE, input),
  revealEditionFile: (input) => ipcRenderer.invoke(IPC_CHANNELS.EDITION_REVEAL_FILE, input),
  submitFeedback: (input) => ipcRenderer.invoke(IPC_CHANNELS.FEEDBACK_SUBMIT, input),
  listMemories: () => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_LIST),
  createMemory: (input) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_CREATE, input),
  updateMemory: (input) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_UPDATE, input),
  deleteMemory: (input) => ipcRenderer.invoke(IPC_CHANNELS.MEMORY_DELETE, input),
  listPersonas: () => ipcRenderer.invoke(IPC_CHANNELS.PERSONA_LIST),
  getActivePersona: () => ipcRenderer.invoke(IPC_CHANNELS.PERSONA_GET_ACTIVE),
  saveCustomPersona: (input) => ipcRenderer.invoke(IPC_CHANNELS.PERSONA_SAVE_CUSTOM, input),
  deleteCustomPersona: (input) => ipcRenderer.invoke(IPC_CHANNELS.PERSONA_DELETE_CUSTOM, input),
  importPersonaYamlFile: () => ipcRenderer.invoke(IPC_CHANNELS.PERSONA_IMPORT_FILE),
  openCustomPersonasDir: () => ipcRenderer.invoke(IPC_CHANNELS.PERSONA_OPEN_DIR),
  setPetIgnoreMouse: (input) => ipcRenderer.invoke(IPC_CHANNELS.PET_SET_IGNORE_MOUSE, input),
  movePetBy: (input) => ipcRenderer.invoke(IPC_CHANNELS.PET_MOVE_BY, input),
  getPetPlacement: () => ipcRenderer.invoke(IPC_CHANNELS.PET_GET_PLACEMENT),
  resetPetPosition: () => ipcRenderer.invoke(IPC_CHANNELS.PET_RESET_POSITION),
  getPetMode: () => ipcRenderer.invoke(IPC_CHANNELS.PET_GET_MODE),
  setPetMode: (input) => ipcRenderer.invoke(IPC_CHANNELS.PET_SET_MODE, input),
  openAccessibilitySettings: () => ipcRenderer.invoke(IPC_CHANNELS.PET_OPEN_ACCESSIBILITY),
  getTypingStats: () => ipcRenderer.invoke(IPC_CHANNELS.PET_GET_TYPING_STATS),
  resetTypingStats: () => ipcRenderer.invoke(IPC_CHANNELS.PET_RESET_TYPING_STATS),
  getTreasureState: () => ipcRenderer.invoke(IPC_CHANNELS.TREASURE_GET_STATE),
  openStampParcel: (input) => ipcRenderer.invoke(IPC_CHANNELS.TREASURE_OPEN_STAMP_PARCEL, input ?? {}),
  rollWardrobeGacha: (input) => ipcRenderer.invoke(IPC_CHANNELS.TREASURE_ROLL_WARDROBE, input ?? {}),
  equipTreasureItem: (input) => ipcRenderer.invoke(IPC_CHANNELS.TREASURE_EQUIP, input),
  redeemTreasureItem: (input) => ipcRenderer.invoke(IPC_CHANNELS.TREASURE_REDEEM, input),
  drawDailyFortune: () => ipcRenderer.invoke(IPC_CHANNELS.TREASURE_DRAW_FORTUNE),
  resetTreasureState: () => ipcRenderer.invoke(IPC_CHANNELS.TREASURE_RESET),
  openSettingsWindow: (input) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_OPEN_SETTINGS, input ?? {}),
  quitApp: () => ipcRenderer.invoke(IPC_CHANNELS.APP_QUIT),
  onEvent: (listener: (event: WorkerEvent) => void) => {
    const handler = (_ipcEvent: Electron.IpcRendererEvent, payload: WorkerEvent) => {
      listener(payload);
    };
    ipcRenderer.on(IPC_CHANNELS.EVENT_PUSH, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.EVENT_PUSH, handler);
    };
  },
};

contextBridge.exposeInMainWorld('paperboy', paperboyApi);
