import { z } from 'zod';
import { isHttpOrHttpsUrl } from './urlSafety';

export const LlmProviderSchema = z.enum(['openai-compatible', 'gemini', 'anthropic']);
export type LlmProvider = z.infer<typeof LlmProviderSchema>;

export const SearchProviderSchema = z.enum(['none', 'llm-native', 'tavily', 'brave', 'serper']);
export type SearchProvider = z.infer<typeof SearchProviderSchema>;

export const EditorialLanguageSchema = z.enum(['zh', 'en']);
export type EditorialLanguage = z.infer<typeof EditorialLanguageSchema>;

const HttpBaseUrlSchema = z
  .string()
  .trim()
  .refine((val) => val === '' || isHttpOrHttpsUrl(val), 'Base URL must use http:// or https://');

const SafeDeliveryDirSchema = z
  .string()
  .trim()
  .max(512)
  .refine((val) => !val.includes('\0'), 'Delivery directory must not contain null bytes');

export const LlmConfigSchema = z.object({
  presetId: z.string().trim().default('openai'),
  provider: LlmProviderSchema.default('openai-compatible'),
  baseUrl: HttpBaseUrlSchema.default('https://api.openai.com/v1'),
  model: z.string().trim().min(1).default('gpt-4o-mini'),
  fastModel: z.string().trim().default(''),
  temperature: z.number().min(0).max(1.5).default(0.55),
  timeoutMs: z.number().int().min(5000).max(180000).default(45000),
  enableWebSearch: z.boolean().default(true),
  searchProvider: SearchProviderSchema.default('llm-native'),
});
export type LlmConfig = z.infer<typeof LlmConfigSchema>;

export const AudioSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  muted: z.boolean().default(false),
  volume: z.number().min(0).max(1).default(0.45),
  enableUiSounds: z.boolean().default(true),
  enableActivitySounds: z.boolean().default(true),
  enableAmbientCroak: z.boolean().default(true),
  quietHoursEnabled: z.boolean().default(true),
  quietStartHour: z.number().int().min(0).max(23).default(23),
  quietEndHour: z.number().int().min(0).max(23).default(7),
});
export type AudioSettings = z.infer<typeof AudioSettingsSchema>;

export const TypingTileDisplayModeSchema = z.enum(['real', 'random', 'off']);
export type TypingTileDisplayMode = z.infer<typeof TypingTileDisplayModeSchema>;

export const TypingSettingsSchema = z.object({
  tileDisplayMode: TypingTileDisplayModeSchema.default('real'),
  showCounter: z.boolean().default(true),
  enableTypingSound: z.boolean().default(false),
  burstKpm: z.number().int().min(120).max(600).default(240),
  dozeAfterSec: z.number().int().min(20).max(600).default(90),
});
export type TypingSettings = z.infer<typeof TypingSettingsSchema>;

export const AppSettingsSchema = z.object({
  personaId: z.string().trim().min(1).default('gentle_traveler'),
  outputLanguage: EditorialLanguageSchema.default('zh'),
  deliveryDir: SafeDeliveryDirSchema.default(''),
  autoOpenPdf: z.boolean().default(true),
  llm: LlmConfigSchema.default({}),
  audio: AudioSettingsSchema.default({}),
  typing: TypingSettingsSchema.default({}),
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export const AppSettingsPatchSchema = z.object({
  personaId: z.string().trim().min(1).optional(),
  outputLanguage: EditorialLanguageSchema.optional(),
  deliveryDir: SafeDeliveryDirSchema.optional(),
  autoOpenPdf: z.boolean().optional(),
  llm: LlmConfigSchema.partial().optional(),
  audio: AudioSettingsSchema.partial().optional(),
  typing: TypingSettingsSchema.partial().optional(),
});
export type AppSettingsPatch = z.infer<typeof AppSettingsPatchSchema>;

export const LlmTestResultSchema = z.object({
  ok: z.boolean(),
  model: z.string(),
  latencyMs: z.number().nonnegative(),
  message: z.string(),
});
export type LlmTestResult = z.infer<typeof LlmTestResultSchema>;

export const SecretPayloadSchema = z.object({
  llmApiKey: z.string().max(512).optional(),
  searchApiKey: z.string().max(512).optional(),
});
export type SecretPayload = z.infer<typeof SecretPayloadSchema>;

export const SecretStatusSchema = z.object({
  hasLlmApiKey: z.boolean(),
  hasSearchApiKey: z.boolean(),
  encryptionAvailable: z.boolean(),
  storageBackend: z.string(),
});
export type SecretStatus = z.infer<typeof SecretStatusSchema>;

export const EngineHealthSchema = z.object({
  ready: z.boolean(),
  status: z.enum(['starting', 'ready', 'restarting', 'stopped', 'error']),
  pid: z.number().int().positive().nullable(),
  uptimeMs: z.number().nonnegative(),
  personaId: z.string(),
  connectorCount: z.number().int().nonnegative(),
  workerRestarts: z.number().int().nonnegative(),
  hasLlmApiKey: z.boolean(),
  version: z.string(),
  lastError: z.string().optional(),
});
export type EngineHealth = z.infer<typeof EngineHealthSchema>;

export const IssueTypeSchema = z.enum(['newspaper', 'magazine', 'auto']);
export type IssueType = z.infer<typeof IssueTypeSchema>;

export const EditorialThemeIdSchema = z.enum(['classic_newspaper', 'frog_zine', 'anime_zine']);
export type EditorialThemeId = z.infer<typeof EditorialThemeIdSchema>;

export const FeedbackVoteSchema = z.enum(['up', 'down']);
export type FeedbackVote = z.infer<typeof FeedbackVoteSchema>;

const SafeIdentifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-zA-Z0-9._-]+$/, 'Identifier must be alphanumeric with . _ -');

export const ProtocolFeedbackSchema = z.object({
  edition: SafeIdentifierSchema,
  item: SafeIdentifierSchema,
  vote: FeedbackVoteSchema,
});
export type ProtocolFeedback = z.infer<typeof ProtocolFeedbackSchema>;

export const FeedbackSubmitInputSchema = ProtocolFeedbackSchema.extend({
  source: z.enum(['protocol', 'bubble']).default('protocol'),
});
export type FeedbackSubmitInput = z.infer<typeof FeedbackSubmitInputSchema>;

export const FeedbackSubmitResultSchema = z.object({
  recorded: z.boolean(),
  replyText: z.string(),
  reaction: z.enum(['happy_hop', 'take_note']),
});
export type FeedbackSubmitResult = z.infer<typeof FeedbackSubmitResultSchema>;

export const QuickReplySchema = z.object({
  id: z.string(),
  label: z.string(),
  value: z.string(),
  icon: z.string().optional(),
});
export type QuickReply = z.infer<typeof QuickReplySchema>;

export const ChatModeSchema = z.enum(['chat', 'editorial']);
export type ChatMode = z.infer<typeof ChatModeSchema>;

export const ChatTurnInputSchema = z.object({
  sessionId: z.string().min(1).default('default'),
  text: z.string().trim().min(1).max(2000),
  quickReplyId: z.string().optional(),
  mode: ChatModeSchema.optional(),
});
export type ChatTurnInput = z.infer<typeof ChatTurnInputSchema>;

export const ChatResetInputSchema = z.object({
  sessionId: z.string().min(1).default('default'),
});
export type ChatResetInput = z.infer<typeof ChatResetInputSchema>;

export const ChatTurnOutputSchema = z.object({
  sessionId: z.string(),
  replyText: z.string(),
  mode: ChatModeSchema.optional(),
  dialogueState: z.enum([
    'IDLE',
    'CHATTING',
    'GUIDING_TOPIC',
    'GUIDING_DURATION',
    'GUIDING_FORMAT',
    'GUIDING_COUNT',
    'CONFIRMING',
    'ACTIVE',
  ]),
  quickReplies: z.array(QuickReplySchema).default([]),
  toolActivities: z.array(z.string()).optional(),
  launchedTaskId: z.string().optional(),
  autoCloseMs: z.number().int().positive().optional(),
});
export type ChatTurnOutput = z.infer<typeof ChatTurnOutputSchema>;

export const ExploreTaskCreateSchema = z.object({
  topicSummary: z.string().trim().min(1).max(300),
  topics: z.array(z.string().trim().min(1)).min(1),
  durationMinutes: z.number().int().min(1).max(10080).default(15),
  recurrence: z.string().trim().optional(),
  issueType: IssueTypeSchema.default('auto'),
  preferredThemeId: EditorialThemeIdSchema.optional(),
  language: EditorialLanguageSchema.optional(),
  minItems: z.number().int().min(1).max(20).default(1),
  maxItems: z.number().int().min(1).max(20).default(7),
});
export type ExploreTaskCreate = z.infer<typeof ExploreTaskCreateSchema>;

export const ExploreTaskSchema = z.object({
  id: z.string(),
  topicSummary: z.string(),
  durationMinutes: z.number().int().positive(),
  recurrence: z.string().nullable(),
  issueType: IssueTypeSchema,
  status: z.enum(['pending', 'exploring', 'curating', 'completed', 'failed', 'cancelled']),
  createdAt: z.string(),
  scheduledDueAt: z.string().nullable(),
});
export type ExploreTask = z.infer<typeof ExploreTaskSchema>;

export const TaskIdInputSchema = z.object({
  taskId: SafeIdentifierSchema,
});
export type TaskIdInput = z.infer<typeof TaskIdInputSchema>;

export const EditionSummarySchema = z.object({
  id: z.string(),
  issueNo: z.number().int().positive(),
  issueType: z.enum(['newspaper', 'magazine']),
  themeId: z.string(),
  title: z.string(),
  status: z.enum(['draft', 'rendering', 'ready_to_claim', 'claimed', 'failed']),
  pdfPath: z.string().nullable(),
  createdAt: z.string(),
});
export type EditionSummary = z.infer<typeof EditionSummarySchema>;

export const EditionClaimInputSchema = z.object({
  editionId: SafeIdentifierSchema,
});
export type EditionClaimInput = z.infer<typeof EditionClaimInputSchema>;

export const EditionClaimResultSchema = z.object({
  editionId: z.string(),
  deliveredPath: z.string(),
  opened: z.boolean(),
});
export type EditionClaimResult = z.infer<typeof EditionClaimResultSchema>;

export const EditionSampleInputSchema = z.object({
  themeId: EditorialThemeIdSchema,
});
export type EditionSampleInput = z.infer<typeof EditionSampleInputSchema>;

export const EditionOpenInputSchema = z.object({
  editionId: SafeIdentifierSchema,
});
export type EditionOpenInput = z.infer<typeof EditionOpenInputSchema>;

export const EditionOpenResultSchema = z.object({
  opened: z.boolean(),
  path: z.string(),
});
export type EditionOpenResult = z.infer<typeof EditionOpenResultSchema>;

export const MemoryCategorySchema = z.enum([
  'long_term',
  'goal',
  'tracking',
  'negative',
  'aesthetic',
]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

export const MemoryItemSchema = z.object({
  id: z.string(),
  category: MemoryCategorySchema,
  content: z.string().min(1).max(500),
  confidence: z.number().min(0).max(1),
  sourceRef: z.string().nullable(),
  createdAt: z.string(),
});
export type MemoryItem = z.infer<typeof MemoryItemSchema>;

export const MemoryCreateInputSchema = z.object({
  category: MemoryCategorySchema,
  content: z.string().trim().min(1).max(500),
});
export type MemoryCreateInput = z.infer<typeof MemoryCreateInputSchema>;

export const MemoryUpdateInputSchema = z.object({
  id: z.string().min(1),
  content: z.string().trim().min(1).max(500),
  category: MemoryCategorySchema.optional(),
});
export type MemoryUpdateInput = z.infer<typeof MemoryUpdateInputSchema>;

export const MemoryDeleteInputSchema = z.object({
  id: z.string().min(1),
});
export type MemoryDeleteInput = z.infer<typeof MemoryDeleteInputSchema>;

export const PersonaDeliveryLinesSchema = z.object({
  ready_to_claim: z.string().trim().min(1).optional(),
  claimed: z.string().trim().min(1).optional(),
  empty_result: z.string().trim().min(1).optional(),
});

export const PersonaConfigSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Persona ID must be 2-40 characters of letters, numbers, _ or -'),
  name: z.string().trim().min(1).max(40),
  description: z.string().trim().min(1).max(300),
  portrait: z.string().trim().optional(),
  voice_rules: z.array(z.string().trim().min(1).max(240)).min(1).max(12),
  onboarding_style: z.object({
    greeting: z.string().trim().min(1).max(240),
    ask_duration: z.string().trim().min(1).max(240),
    ask_format: z.string().trim().min(1).max(240),
    ask_count: z.string().trim().min(1).max(240).optional(),
    confirm_prefix: z.string().trim().min(1).max(120).optional(),
    depart_ack: z.string().trim().min(1).max(240),
  }),
  feedback_lines: z.object({
    up: z.string().trim().min(1).max(240),
    down: z.string().trim().min(1).max(240),
  }),
  delivery_lines: PersonaDeliveryLinesSchema.optional(),
  editor_note_prompt: z.string().trim().min(1).max(600),
});
export type PersonaConfig = z.infer<typeof PersonaConfigSchema>;

export const PersonaSummarySchema = PersonaConfigSchema.extend({
  isBuiltin: z.boolean(),
  portraitAsset: z.string(),
  yamlText: z.string(),
});
export type PersonaSummary = z.infer<typeof PersonaSummarySchema>;

export const PersonaSaveCustomInputSchema = z.object({
  yamlText: z.string().trim().min(10).max(20_000),
});
export type PersonaSaveCustomInput = z.infer<typeof PersonaSaveCustomInputSchema>;

export const PersonaDeleteCustomInputSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(40)
    .regex(/^[a-zA-Z0-9_-]+$/),
});
export type PersonaDeleteCustomInput = z.infer<typeof PersonaDeleteCustomInputSchema>;

export const BubbleDirectionSchema = z.enum(['top', 'bottom', 'left', 'right']);
export type BubbleDirection = z.infer<typeof BubbleDirectionSchema>;

export const ScreenRectSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
});
export type ScreenRect = z.infer<typeof ScreenRectSchema>;

export const PetPlacementInfoSchema = z.object({
  bounds: ScreenRectSchema,
  workArea: ScreenRectSchema,
  preferredBubbleSide: BubbleDirectionSchema,
  frogTop: z.number().default(404),
});
export type PetPlacementInfo = z.infer<typeof PetPlacementInfoSchema>;

export const PetMoveInputSchema = z.object({
  dx: z.number().finite().min(-2000).max(2000),
  dy: z.number().finite().min(-2000).max(2000),
  clampToWorkArea: z.boolean().default(true),
});
export type PetMoveInput = z.infer<typeof PetMoveInputSchema>;

export const PetIgnoreMouseInputSchema = z.object({
  ignore: z.boolean(),
});
export type PetIgnoreMouseInput = z.infer<typeof PetIgnoreMouseInputSchema>;

export const PetModeSchema = z.enum(['companion', 'typing']);
export type PetMode = z.infer<typeof PetModeSchema>;

export const PetModeSetInputSchema = z.object({
  mode: PetModeSchema,
  promptAccessibility: z.boolean().default(false),
});
export type PetModeSetInput = z.infer<typeof PetModeSetInputSchema>;

export const TypingMonitorStatusSchema = z.object({
  mode: PetModeSchema,
  source: z.enum(['global', 'demo', 'inactive']),
  permissionGranted: z.boolean(),
  hookAvailable: z.boolean(),
  needsAccessibilityPrompt: z.boolean(),
});
export type TypingMonitorStatus = z.infer<typeof TypingMonitorStatusSchema>;

export const PetTypingKeyEventSchema = z.object({
  hand: z.enum(['L', 'R']),
  kind: z.enum(['key', 'enter', 'backspace', 'space']),
  label: z.string().max(12),
  kpm: z.number().nonnegative(),
  demo: z.boolean().default(false),
  totalKeystrokes: z.number().int().nonnegative().optional(),
  todayKeystrokes: z.number().int().nonnegative().optional(),
});
export type PetTypingKeyEvent = z.infer<typeof PetTypingKeyEventSchema>;

export const TypingStatsSchema = z.object({
  totalKeystrokes: z.number().int().nonnegative().default(0),
  todayKeystrokes: z.number().int().nonnegative().default(0),
  todayDate: z.string().default(''),
  totalEnters: z.number().int().nonnegative().default(0),
  peakKpm: z.number().int().nonnegative().default(0),
  dailyHistory: z.record(z.number().int().nonnegative()).default({}),
  firstTypedAt: z.string().nullable().default(null),
  lastTypedAt: z.string().nullable().default(null),
});
export type TypingStats = z.infer<typeof TypingStatsSchema>;

export const WorkerEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('engine.status'),
    payload: EngineHealthSchema,
  }),
  z.object({
    type: z.literal('task.progress'),
    payload: z.object({
      taskId: z.string(),
      stage: z.string(),
      percent: z.number().min(0).max(100),
      message: z.string(),
    }),
  }),
  z.object({
    type: z.literal('edition.ready_to_render'),
    payload: z.object({
      editionId: z.string(),
      issueNo: z.number().int().positive(),
      issueType: z.enum(['newspaper', 'magazine']),
      themeId: z.string().default('classic_newspaper'),
      title: z.string(),
      html: z.string(),
    }),
  }),
  z.object({
    type: z.literal('edition.ready_to_claim'),
    payload: EditionSummarySchema,
  }),
  z.object({
    type: z.literal('settings.changed'),
    payload: AppSettingsSchema,
  }),
  z.object({
    type: z.literal('persona.changed'),
    payload: PersonaSummarySchema,
  }),
  z.object({
    type: z.literal('pet.react'),
    payload: z.object({
      action: z.enum([
        'happy_hop',
        'take_note',
        'confused',
        'search_peek',
        'hold_paper',
        'deliver_gift',
        'react_click',
      ]),
      miniBubbleText: z.string().optional(),
      durationMs: z.number().int().positive().default(3000),
    }),
  }),
  z.object({
    type: z.literal('pet.mode'),
    payload: TypingMonitorStatusSchema,
  }),
  z.object({
    type: z.literal('pet.typing'),
    payload: PetTypingKeyEventSchema,
  }),
  z.object({
    type: z.literal('pet.typing_stats'),
    payload: TypingStatsSchema,
  }),
]);
export type WorkerEvent = z.infer<typeof WorkerEventSchema>;
