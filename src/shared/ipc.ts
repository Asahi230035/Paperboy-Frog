import type {
  AppSettings,
  AppSettingsPatch,
  ChatResetInput,
  ChatTurnInput,
  ChatTurnOutput,
  EditionClaimInput,
  EditionClaimResult,
  EditionOpenInput,
  EditionOpenResult,
  EditionSampleInput,
  EditionSummary,
  EngineHealth,
  ExploreTask,
  ExploreTaskCreate,
  FeedbackSubmitInput,
  FeedbackSubmitResult,
  LlmTestResult,
  MemoryCreateInput,
  MemoryDeleteInput,
  MemoryItem,
  MemoryUpdateInput,
  PersonaDeleteCustomInput,
  PersonaSaveCustomInput,
  PersonaSummary,
  PetIgnoreMouseInput,
  PetModeSetInput,
  PetMoveInput,
  PetPlacementInfo,
  SecretPayload,
  SecretStatus,
  SettingsOpenInput,
  TaskIdInput,
  TreasureDrawFortuneResult,
  TreasureEquipInput,
  TreasureOpenBatchResult,
  TreasureOpenParcelInput,
  TreasureRedeemInput,
  TreasureRollWardrobeInput,
  TreasureState,
  TypingMonitorStatus,
  TypingStats,
  WorkerEvent,
} from './types';

export const IPC_CHANNELS = {
  ENGINE_HEALTH: 'engine:health',
  ENGINE_RESTART: 'engine:restart',
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_PICK_DELIVERY_DIR: 'settings:pick-delivery-dir',
  SECRETS_STATUS: 'secrets:status',
  SECRETS_SET: 'secrets:set',
  SECRETS_CLEAR: 'secrets:clear',
  LLM_TEST: 'llm:test',
  CHAT_TURN: 'chat:turn',
  CHAT_RESET: 'chat:reset',
  TASK_LIST: 'task:list',
  TASK_CREATE: 'task:create',
  TASK_CANCEL: 'task:cancel',
  TASK_RUN_NOW: 'task:run-now',
  TASK_RETRY: 'task:retry',
  EDITION_LIST: 'edition:list',
  EDITION_PENDING: 'edition:pending',
  EDITION_SAMPLE: 'edition:sample',
  EDITION_CLAIM: 'edition:claim',
  EDITION_RETRY: 'edition:retry',
  EDITION_OPEN_FILE: 'edition:open-file',
  EDITION_REVEAL_FILE: 'edition:reveal-file',
  FEEDBACK_SUBMIT: 'feedback:submit',
  MEMORY_LIST: 'memory:list',
  MEMORY_CREATE: 'memory:create',
  MEMORY_UPDATE: 'memory:update',
  MEMORY_DELETE: 'memory:delete',
  PERSONA_LIST: 'persona:list',
  PERSONA_GET_ACTIVE: 'persona:get-active',
  PERSONA_SAVE_CUSTOM: 'persona:save-custom',
  PERSONA_DELETE_CUSTOM: 'persona:delete-custom',
  PERSONA_IMPORT_FILE: 'persona:import-file',
  PERSONA_OPEN_DIR: 'persona:open-dir',
  PET_SET_IGNORE_MOUSE: 'pet:set-ignore-mouse',
  PET_MOVE_BY: 'pet:move-by',
  PET_GET_PLACEMENT: 'pet:get-placement',
  PET_RESET_POSITION: 'pet:reset-position',
  PET_GET_MODE: 'pet:get-mode',
  PET_SET_MODE: 'pet:set-mode',
  PET_OPEN_ACCESSIBILITY: 'pet:open-accessibility',
  PET_GET_TYPING_STATS: 'pet:get-typing-stats',
  PET_RESET_TYPING_STATS: 'pet:reset-typing-stats',
  TREASURE_GET_STATE: 'treasure:get-state',
  TREASURE_OPEN_STAMP_PARCEL: 'treasure:open-stamp-parcel',
  TREASURE_ROLL_WARDROBE: 'treasure:roll-wardrobe',
  TREASURE_EQUIP: 'treasure:equip',
  TREASURE_REDEEM: 'treasure:redeem',
  TREASURE_DRAW_FORTUNE: 'treasure:draw-fortune',
  TREASURE_RESET: 'treasure:reset',
  WINDOW_OPEN_SETTINGS: 'window:open-settings',
  APP_QUIT: 'app:quit',
  EVENT_PUSH: 'event:push',
} as const;

export interface WorkerRpcContract {
  'worker:ping': {
    params: undefined;
    result: { ok: true; pid: number; uptimeMs: number };
  };
  'worker:sync-secrets': {
    params: {
      llmApiKey: string | null;
      searchApiKey: string | null;
      settings: AppSettings;
    };
    result: { synced: true; hasLlmApiKey: boolean };
  };
  'worker:shutdown': {
    params: undefined;
    result: { ok: true };
  };
  'engine:health': {
    params: undefined;
    result: EngineHealth;
  };
  'llm:test': {
    params: undefined;
    result: LlmTestResult;
  };
  'chat:turn': {
    params: ChatTurnInput;
    result: ChatTurnOutput;
  };
  'chat:reset': {
    params: ChatResetInput;
    result: { reset: true };
  };
  'task:list': {
    params: undefined;
    result: ExploreTask[];
  };
  'task:create': {
    params: ExploreTaskCreate;
    result: ExploreTask;
  };
  'task:cancel': {
    params: TaskIdInput;
    result: { cancelled: boolean };
  };
  'task:run-now': {
    params: TaskIdInput;
    result: { triggered: boolean };
  };
  'task:retry': {
    params: TaskIdInput;
    result: ExploreTask;
  };
  'edition:list': {
    params: undefined;
    result: EditionSummary[];
  };
  'edition:get': {
    params: { editionId: string };
    result: EditionSummary | null;
  };
  'edition:pending': {
    params: undefined;
    result: EditionSummary[];
  };
  'edition:sample': {
    params: EditionSampleInput;
    result: EditionSummary;
  };
  'edition:mark-rendered': {
    params: {
      editionId: string;
      pdfPath: string;
      qaReportJson: string;
    };
    result: EditionSummary;
  };
  'edition:mark-failed': {
    params: {
      editionId: string;
      errorMessage: string;
    };
    result: { updated: boolean };
  };
  'edition:claim': {
    params: EditionClaimInput & { deliveredPath?: string };
    result: EditionClaimResult;
  };
  'edition:retry': {
    params: EditionClaimInput;
    result: EditionSummary;
  };
  'feedback:submit': {
    params: FeedbackSubmitInput;
    result: FeedbackSubmitResult;
  };
  'memory:list': {
    params: undefined;
    result: MemoryItem[];
  };
  'memory:create': {
    params: MemoryCreateInput;
    result: MemoryItem;
  };
  'memory:update': {
    params: MemoryUpdateInput;
    result: MemoryItem;
  };
  'memory:delete': {
    params: MemoryDeleteInput;
    result: { deleted: boolean };
  };
  'persona:list': {
    params: undefined;
    result: PersonaSummary[];
  };
  'persona:get-active': {
    params: undefined;
    result: PersonaSummary;
  };
  'persona:save-custom': {
    params: PersonaSaveCustomInput;
    result: PersonaSummary;
  };
  'persona:delete-custom': {
    params: PersonaDeleteCustomInput;
    result: { deleted: boolean; activePersonaId: string };
  };
}

export type WorkerRpcMethod = keyof WorkerRpcContract;

export interface WorkerRpcRequest<M extends WorkerRpcMethod = WorkerRpcMethod> {
  kind: 'rpc:request';
  id: string;
  method: M;
  params: WorkerRpcContract[M]['params'];
}

export interface WorkerRpcSuccess<M extends WorkerRpcMethod = WorkerRpcMethod> {
  kind: 'rpc:response';
  id: string;
  ok: true;
  result: WorkerRpcContract[M]['result'];
}

export interface WorkerRpcFailure {
  kind: 'rpc:response';
  id: string;
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export type WorkerRpcResponse<M extends WorkerRpcMethod = WorkerRpcMethod> =
  WorkerRpcSuccess<M> | WorkerRpcFailure;

export interface WorkerEventEnvelope {
  kind: 'worker:event';
  event: WorkerEvent;
}

export interface HostImageProcessRequest {
  base64: string;
  mimeType: string;
  targetSlot: 'landscape' | 'portrait' | 'square';
  maxWidth: number;
  quality: number;
}

export interface HostImageProcessResponse {
  dataUri: string;
  width: number;
  height: number;
  byteLength: number;
}

export interface HostRpcRequest {
  kind: 'host:request';
  id: string;
  method: 'host:process-image';
  params: HostImageProcessRequest;
}

export interface HostRpcResponse {
  kind: 'host:response';
  id: string;
  ok: boolean;
  result?: HostImageProcessResponse | null;
  error?: string;
}

export type WorkerPortMessage =
  WorkerRpcRequest | WorkerRpcResponse | WorkerEventEnvelope | HostRpcRequest | HostRpcResponse;

export interface PaperboyBridgeApi {
  getEngineHealth(): Promise<EngineHealth>;
  restartEngine(): Promise<EngineHealth>;
  getSettings(): Promise<AppSettings>;
  updateSettings(patch: AppSettingsPatch): Promise<AppSettings>;
  pickDeliveryDir(): Promise<{ cancelled: boolean; path?: string }>;
  getSecretStatus(): Promise<SecretStatus>;
  setSecrets(payload: SecretPayload): Promise<SecretStatus>;
  clearSecrets(): Promise<SecretStatus>;
  testLlmConnection(): Promise<LlmTestResult>;
  sendChatTurn(input: ChatTurnInput): Promise<ChatTurnOutput>;
  resetChatSession(input?: ChatResetInput): Promise<{ reset: true }>;
  listTasks(): Promise<ExploreTask[]>;
  createTask(input: ExploreTaskCreate): Promise<ExploreTask>;
  cancelTask(input: TaskIdInput): Promise<{ cancelled: boolean }>;
  runTaskNow(input: TaskIdInput): Promise<{ triggered: boolean }>;
  retryTask(input: TaskIdInput): Promise<ExploreTask>;
  listEditions(): Promise<EditionSummary[]>;
  listPendingEditions(): Promise<EditionSummary[]>;
  printSampleEdition(input: EditionSampleInput): Promise<EditionSummary>;
  claimEdition(input: EditionClaimInput): Promise<EditionClaimResult>;
  retryEdition(input: EditionClaimInput): Promise<EditionSummary>;
  openEditionFile(input: EditionOpenInput): Promise<EditionOpenResult>;
  revealEditionFile(input: EditionOpenInput): Promise<EditionOpenResult>;
  submitFeedback(input: FeedbackSubmitInput): Promise<FeedbackSubmitResult>;
  listMemories(): Promise<MemoryItem[]>;
  createMemory(input: MemoryCreateInput): Promise<MemoryItem>;
  updateMemory(input: MemoryUpdateInput): Promise<MemoryItem>;
  deleteMemory(input: MemoryDeleteInput): Promise<{ deleted: boolean }>;
  listPersonas(): Promise<PersonaSummary[]>;
  getActivePersona(): Promise<PersonaSummary>;
  saveCustomPersona(input: PersonaSaveCustomInput): Promise<PersonaSummary>;
  deleteCustomPersona(
    input: PersonaDeleteCustomInput,
  ): Promise<{ deleted: boolean; activePersonaId: string }>;
  importPersonaYamlFile(): Promise<{ cancelled: boolean; persona?: PersonaSummary }>;
  openCustomPersonasDir(): Promise<{ opened: boolean; path: string }>;
  setPetIgnoreMouse(input: PetIgnoreMouseInput): Promise<void>;
  movePetBy(input: PetMoveInput): Promise<PetPlacementInfo>;
  getPetPlacement(): Promise<PetPlacementInfo>;
  resetPetPosition(): Promise<PetPlacementInfo>;
  getPetMode(): Promise<TypingMonitorStatus>;
  setPetMode(input: PetModeSetInput): Promise<TypingMonitorStatus>;
  openAccessibilitySettings(): Promise<{ opened: boolean }>;
  getTypingStats(): Promise<TypingStats>;
  resetTypingStats(): Promise<TypingStats>;
  getTreasureState(): Promise<TreasureState>;
  openStampParcel(input?: TreasureOpenParcelInput): Promise<TreasureOpenBatchResult>;
  rollWardrobeGacha(input?: TreasureRollWardrobeInput): Promise<TreasureOpenBatchResult>;
  equipTreasureItem(input: TreasureEquipInput): Promise<TreasureState>;
  redeemTreasureItem(input: TreasureRedeemInput): Promise<TreasureState>;
  drawDailyFortune(): Promise<TreasureDrawFortuneResult>;
  resetTreasureState(): Promise<TreasureState>;
  openSettingsWindow(input?: SettingsOpenInput): Promise<void>;
  quitApp(): Promise<void>;
  onEvent(listener: (event: WorkerEvent) => void): () => void;
}
