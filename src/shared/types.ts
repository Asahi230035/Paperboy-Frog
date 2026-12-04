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
  enableSerendipity: z.boolean().default(true),
  stampChargeTarget: z.number().int().min(50).max(500).default(150),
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
  spendableKeystrokes: z.number().int().nonnegative().optional(),
  stampChargeProgress: z.number().int().nonnegative().optional(),
  stampChargeTarget: z.number().int().positive().optional(),
  pendingStampParcels: z.number().int().nonnegative().optional(),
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

export const SettingsTabIdSchema = z.enum([
  'model',
  'editions',
  'persona',
  'memory',
  'treasure',
  'engine',
]);
export type SettingsTabId = z.infer<typeof SettingsTabIdSchema>;

export const SettingsOpenInputSchema = z.object({
  tab: SettingsTabIdSchema.optional(),
});
export type SettingsOpenInput = z.infer<typeof SettingsOpenInputSchema>;

export const TreasureRaritySchema = z.enum(['N', 'R', 'SR', 'SSR']);
export type TreasureRarity = z.infer<typeof TreasureRaritySchema>;

export const TreasureSlotSchema = z.enum(['head', 'desk', 'aura', 'stamp']);
export type TreasureSlot = z.infer<typeof TreasureSlotSchema>;

export const WearableSlotSchema = z.enum(['head', 'desk', 'aura']);
export type WearableSlot = z.infer<typeof WearableSlotSchema>;

export const EquippedLoadoutSchema = z.object({
  head: z.string().nullable().default(null),
  desk: z.string().nullable().default(null),
  aura: z.string().nullable().default(null),
});
export type EquippedLoadout = z.infer<typeof EquippedLoadoutSchema>;

export const FortuneBuffKindSchema = z.enum([
  'wardrobe_discount',
  'stamp_boost',
  'serendipity_boost',
  'bonus_points',
]);
export type FortuneBuffKind = z.infer<typeof FortuneBuffKindSchema>;

export const DailyFortuneSchema = z.object({
  date: z.string(),
  slipId: z.string(),
  grade: z.enum(['上上签', '大吉', '中吉', '小吉']),
  title: z.string(),
  goodFor: z.string(),
  avoidFor: z.string(),
  frogNote: z.string(),
  buffKind: FortuneBuffKindSchema,
  buffLabel: z.string(),
});
export type DailyFortune = z.infer<typeof DailyFortuneSchema>;

export const TreasureHistoryEntrySchema = z.object({
  id: z.string(),
  kind: z.enum(['stamp_parcel', 'wardrobe_gacha', 'redeem', 'serendipity', 'fortune']),
  timestamp: z.string(),
  summary: z.string(),
  itemId: z.string().optional(),
  rarity: TreasureRaritySchema.optional(),
  isNew: z.boolean().optional(),
});
export type TreasureHistoryEntry = z.infer<typeof TreasureHistoryEntrySchema>;

export const TreasureStateSchema = z.object({
  /** Isolated spendable typing points: grows 1:1 with real keystrokes, deducted ONLY by wardrobe gacha. */
  spendableKeystrokes: z.number().int().nonnegative().default(0),
  /** Lifetime total points spent on wardrobe gacha (analytics only). */
  spentKeystrokes: z.number().int().nonnegative().default(0),
  /** Progress toward the next free cumulative Stamp Parcel (driven by non-decreasing lifetime typing). */
  stampChargeProgress: z.number().int().nonnegative().default(0),
  /** Pending unopened free Stamp Parcels triggered by cumulative typing milestones. */
  pendingStampParcels: z.number().int().nonnegative().default(0),
  /** Total Stamp Parcels opened. */
  totalStampParcelsOpened: z.number().int().nonnegative().default(0),
  /** Total Wardrobe Gacha draws performed. */
  totalWardrobeDraws: z.number().int().nonnegative().default(0),
  /** Duplicate conversion currency redeemable for any unowned item. */
  waxSeals: z.number().int().nonnegative().default(0),
  /** Pity counters (independent per pool). */
  stampPitySinceSr: z.number().int().nonnegative().default(0),
  wardrobePitySinceSr: z.number().int().nonnegative().default(0),
  wardrobePitySinceSsr: z.number().int().nonnegative().default(0),
  /** Owned count map: itemId -> quantity owned. */
  collection: z.record(z.number().int().positive()).default({}),
  /** Currently worn pixel accessories on the desktop frog. */
  equipped: EquippedLoadoutSchema.default({}),
  /** Daily fortune slip (valid when dailyFortune.date === today YYYY-MM-DD). */
  dailyFortune: DailyFortuneSchema.nullable().default(null),
  /** Recent activity log (capped at 20 entries). */
  recentHistory: z.array(TreasureHistoryEntrySchema).default([]),
  /** Lifetime count & cooldown timestamp for typing serendipity events. */
  serendipityCount: z.number().int().nonnegative().default(0),
  lastSerendipityAtMs: z.number().int().nonnegative().default(0),
});
export type TreasureState = z.infer<typeof TreasureStateSchema>;

export const TreasureDrawOutcomeSchema = z.object({
  pool: z.enum(['stamp', 'wardrobe']),
  itemId: z.string(),
  name: z.string(),
  slot: TreasureSlotSchema,
  rarity: TreasureRaritySchema,
  flavor: z.string(),
  isNew: z.boolean(),
  waxSealsGained: z.number().int().nonnegative(),
  pityTriggered: z.enum(['none', 'sr_pity', 'ssr_soft', 'ssr_hard']).default('none'),
});
export type TreasureDrawOutcome = z.infer<typeof TreasureDrawOutcomeSchema>;

export const TreasureOpenBatchResultSchema = z.object({
  outcomes: z.array(TreasureDrawOutcomeSchema),
  pointsSpent: z.number().int().nonnegative().default(0),
  state: TreasureStateSchema,
});
export type TreasureOpenBatchResult = z.infer<typeof TreasureOpenBatchResultSchema>;

export const TreasureOpenParcelInputSchema = z.object({
  count: z.number().int().min(1).max(10).default(1),
});
export type TreasureOpenParcelInput = z.infer<typeof TreasureOpenParcelInputSchema>;

export const TreasureRollWardrobeInputSchema = z.object({
  count: z.union([z.literal(1), z.literal(5)]).default(1),
});
export type TreasureRollWardrobeInput = z.infer<typeof TreasureRollWardrobeInputSchema>;

export const TreasureEquipInputSchema = z.object({
  slot: WearableSlotSchema,
  itemId: z.string().nullable(),
});
export type TreasureEquipInput = z.infer<typeof TreasureEquipInputSchema>;

export const TreasureRedeemInputSchema = z.object({
  itemId: SafeIdentifierSchema,
});
export type TreasureRedeemInput = z.infer<typeof TreasureRedeemInputSchema>;

export const TreasureSerendipityEventSchema = z.object({
  kind: z.enum(['points_crit', 'clover_seals', 'bonus_parcel', 'fortune_whisper']),
  toastText: z.string(),
  pointsGained: z.number().int().nonnegative().default(0),
  sealsGained: z.number().int().nonnegative().default(0),
  parcelGained: z.boolean().default(false),
});
export type TreasureSerendipityEvent = z.infer<typeof TreasureSerendipityEventSchema>;

export const TreasureDrawFortuneResultSchema = z.object({
  alreadyDrawnToday: z.boolean(),
  fortune: DailyFortuneSchema,
  bonusPointsGranted: z.number().int().nonnegative().default(0),
  state: TreasureStateSchema,
});
export type TreasureDrawFortuneResult = z.infer<typeof TreasureDrawFortuneResultSchema>;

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
  z.object({
    type: z.literal('pet.treasure_state'),
    payload: TreasureStateSchema,
  }),
  z.object({
    type: z.literal('pet.serendipity'),
    payload: TreasureSerendipityEventSchema,
  }),
  z.object({
    type: z.literal('settings.navigate'),
    payload: z.object({
      tab: SettingsTabIdSchema,
    }),
  }),
]);
export type WorkerEvent = z.infer<typeof WorkerEventSchema>;
