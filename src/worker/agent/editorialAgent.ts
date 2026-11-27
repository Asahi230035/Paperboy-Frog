import { z } from 'zod';
import {
  ArticleLayoutVariantSchema,
  EditorialBlockKindSchema,
  SpotIllustrationKindSchema,
  type EditorialBlock,
  type SpotIllustrationKind,
} from '@shared/edition';
import type { EditorialLanguage, ExploreTaskCreate, MemoryItem, WorkerEvent } from '@shared/types';
import type { BaseConnector, ContentItem, ExploreQuery } from '../connectors/base';
import { sanitizeBangumiSummary } from '../connectors/bangumi';
import { cleanRssSnippet } from '../connectors/rss';
import type { ConnectorRegistry } from '../connectors/registry';
import { fetchAndExtractWebArticle } from '../connectors/webExtractor';
import type { ExploreBudgetLimiter } from '../explorer/budget';
import { deduplicateContentItems } from '../explorer/dedup';
import { buildFrogEditorialSystemPrompt } from '../explorer/editorialPipeline';
import type { UnifiedLlmClient } from '../llm/client';
import type { PersonaConfig, PersonaManager } from '../persona/loader';
import { runReActAgent } from './reactRunner';
import { AgentToolRegistry } from './toolRegistry';

const SearchSourcesSchema = z.object({
  keywords: z
    .array(z.string().trim().min(1).max(80))
    .min(1)
    .max(5)
    .describe('Focused Chinese and/or English search keywords for this round'),
  focusArea: z
    .enum(['auto', 'web', 'tech', 'game', 'anime', 'academic'])
    .optional()
    .describe('Optional source bias for connector selection'),
  limitPerSource: z.number().int().min(3).max(12).optional(),
});

const ReadArticleDeepSchema = z.object({
  itemUids: z
    .array(z.string().trim().min(1))
    .min(1)
    .max(4)
    .describe('Candidate itemUids from search_sources to deep-read and verify full text/images'),
});

const BlueprintArticleSlotSchema = z.object({
  articleId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/),
  sourceUids: z
    .array(z.string().trim().min(1))
    .min(1)
    .max(4)
    .describe(
      '1+ verified itemUids from search_sources (pass 2-3 UIDs to synthesize related sources into one deep story)',
    ),
  role: z.enum(['lead', 'feature', 'brief', 'treasure']).default('feature'),
  angle: z
    .string()
    .trim()
    .max(180)
    .optional()
    .describe('Editorial angle or synthesis instruction for the writer pass'),
  layoutVariant: ArticleLayoutVariantSchema.optional(),
  spotKind: SpotIllustrationKindSchema.optional(),
});

const BlueprintBlockSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/),
  kind: EditorialBlockKindSchema,
  heading: z.string().trim().max(90).optional(),
  kicker: z.string().trim().max(60).optional(),
  transitionNote: z.string().trim().max(260).optional(),
  articleIds: z.array(z.string().trim().min(1)).max(10).default([]),
  quoteText: z.string().trim().max(320).optional(),
  quoteAttribution: z.string().trim().max(110).optional(),
  frogComment: z.string().trim().max(320).optional(),
  accent: z.enum(['crimson', 'navy', 'ochre', 'indigo', 'forest']).optional(),
  columns: z.union([z.literal(1), z.literal(2)]).optional(),
  spotKind: SpotIllustrationKindSchema.optional(),
});

const FinalizeBlueprintSchema = z.object({
  themeId: z.enum(['classic_newspaper', 'frog_zine', 'anime_zine']),
  issueTitle: z.string().trim().min(2).max(120),
  issueSubtitle: z.string().trim().min(4).max(260),
  weatherLine: z.string().trim().max(55).optional(),
  frogEditorNote: z.string().trim().min(15).max(460),
  editorialRationale: z.string().trim().max(360).optional(),
  articleSlots: z.array(BlueprintArticleSlotSchema).min(1).max(20),
  blocks: z.array(BlueprintBlockSchema).max(16).default([]),
});

export type BlueprintArticleSlot = z.infer<typeof BlueprintArticleSlotSchema>;

export interface EditorialBlueprint {
  themeId: 'classic_newspaper' | 'frog_zine' | 'anime_zine';
  issueTitle: string;
  issueSubtitle: string;
  weatherLine?: string;
  frogEditorNote: string;
  editorialRationale?: string;
  articleSlots: BlueprintArticleSlot[];
  blocks: EditorialBlock[];
}

export interface EditorialAgentInput {
  taskId: string;
  issueNo: number;
  taskSpec: ExploreTaskCreate;
  language: EditorialLanguage;
  persona: PersonaConfig;
  personaManager: PersonaManager;
  memories: readonly MemoryItem[];
  deliveredSet: ReadonlySet<string>;
  registry: ConnectorRegistry;
  extraConnectors?: readonly BaseConnector[];
  llmClient: UnifiedLlmClient;
  budget: ExploreBudgetLimiter;
  enableWebEnrichment?: boolean;
  emitEvent: (event: WorkerEvent) => void;
  onRecordSourceStat?: (
    sourcePlatform: string,
    domain: string,
    hits: number,
    lastError: string | null,
  ) => Promise<void>;
}

export interface EditorialAgentOutcome {
  blueprint: EditorialBlueprint | null;
  collectedItems: ContentItem[];
  stepsUsed: number;
  tokensUsed: number;
}

function selectConnectorsByFocus(
  registry: ConnectorRegistry,
  query: ExploreQuery,
  focusArea: string | undefined,
  extraConnectors: readonly BaseConnector[],
): BaseConnector[] {
  if (!focusArea || focusArea === 'auto') {
    return [...registry.selectForQuery(query, 4), ...extraConnectors];
  }
  const byId = new Map(registry.list().map((c) => [c.id, c]));
  const pick = (ids: string[]) =>
    ids.map((id) => byId.get(id)).filter((c): c is BaseConnector => Boolean(c));

  const preferred =
    focusArea === 'tech'
      ? pick(['github', 'hackernews', 'arxiv', 'web_news_search'])
      : focusArea === 'game'
        ? pick(['steam', 'reddit', 'web_news_search', 'rss'])
        : focusArea === 'anime'
          ? pick(['bangumi', 'reddit', 'web_news_search'])
          : focusArea === 'academic'
            ? pick(['arxiv', 'hackernews', 'web_news_search'])
            : pick(['web_news_search', 'rss', 'reddit']);

  const merged = preferred.length > 0 ? preferred : registry.selectForQuery(query, 4);
  return [...merged, ...extraConnectors];
}

function cleanTextForAgent(raw: string, platform: string): string {
  return platform.toLowerCase() === 'bangumi' ? sanitizeBangumiSummary(raw) : cleanRssSnippet(raw);
}

/**
 * Lightweight Autonomous Editorial Blueprint Agent:
 * Uses a compact 3-tool ReAct loop (`search_sources` -> `read_article_deep` -> `finalize_editorial_blueprint`)
 * so the LLM exercises real agency (refining off-topic queries, multi-source synthesis, modular block art
 * direction) without ever dumping 15k chars of prose inside a single truncated tool call.
 * Full prose writing & image inlining happen cleanly downstream in the unified resilient batch pipeline.
 */
export async function runEditorialBlueprintAgent(
  input: EditorialAgentInput,
): Promise<EditorialAgentOutcome> {
  const candidatesByUid = new Map<string, ContentItem>();
  let finalizedBlueprint: EditorialBlueprint | null = null;
  const targetCount = Math.max(1, Math.min(20, input.taskSpec.maxItems ?? 7));

  const registry = new AgentToolRegistry();

  // Tool 1: Multi-round autonomous source search
  registry.register({
    name: 'search_sources',
    description:
      'Search public open-web sources (news, GitHub, HN, Steam, Bangumi, Reddit, arXiv, RSS) with focused keywords. Inspect returned titles/snippets; if thin or off-topic, refine keywords and call again.',
    statusLabel: '正在多源探索并评估切题度…',
    inputSchema: SearchSourcesSchema,
    execute: async (args) => {
      if (!input.budget.consumeRound()) {
        return {
          ok: false,
          error: 'Search round budget reached; finalize blueprint with current candidates.',
        };
      }
      const query: ExploreQuery = {
        topics: input.taskSpec.topics,
        keywords: args.keywords,
        issueType: input.taskSpec.issueType,
        language: input.language,
        isWildcard: false,
      };
      const connectors = selectConnectorsByFocus(
        input.registry,
        query,
        args.focusArea,
        input.extraConnectors ?? [],
      );
      const limit =
        args.limitPerSource ?? Math.max(5, Math.min(10, Math.ceil(targetCount / 2) + 3));
      const fetched: ContentItem[] = [];

      const results = await Promise.allSettled(
        connectors.map(async (conn) => {
          if (!input.budget.consumeHttpRequests(1)) return [] as ContentItem[];
          const domain = args.keywords[0] ?? input.taskSpec.topics[0] ?? 'general';
          try {
            let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
            const items = await Promise.race([
              conn.explore(query, limit),
              new Promise<ContentItem[]>((_, rej) => {
                timeoutHandle = setTimeout(() => rej(new Error('Connector timeout')), 11_000);
              }),
            ]).finally(() => {
              if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
            });
            await input.onRecordSourceStat?.(conn.id, domain, items.length, null);
            return items;
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            await input.onRecordSourceStat?.(conn.id, domain, 0, msg);
            return [] as ContentItem[];
          }
        }),
      );

      for (const r of results) {
        if (r.status === 'fulfilled') fetched.push(...r.value);
      }

      const deduped = deduplicateContentItems(fetched, input.deliveredSet);
      for (const item of deduped) {
        if (!candidatesByUid.has(item.uid)) {
          candidatesByUid.set(item.uid, item);
        }
      }

      const preview = deduped.slice(0, 14).map((it) => ({
        uid: it.uid,
        platform: it.sourcePlatform,
        title: it.title.slice(0, 110),
        evidenceLevel: it.evidenceLevel,
        hasMedia: it.mediaUrls.length > 0,
        snippet: (it.rawText ?? '').slice(0, 180),
      }));

      return {
        ok: true,
        count: deduped.length,
        totalPool: candidatesByUid.size,
        summary: `检索到 ${deduped.length} 条候选线索（累计 ${candidatesByUid.size} 条）`,
        items: preview,
      };
    },
  });

  // Tool 2: Selective Readability deep-read for lead candidates
  registry.register({
    name: 'read_article_deep',
    description:
      'Fetch full webpage text and editorial images for 1-4 promising itemUids so you can verify substance before deciding lead stories and multi-source syntheses.',
    statusLabel: '正在深读重点候选原文与配图…',
    inputSchema: ReadArticleDeepSchema,
    execute: async (args) => {
      if (input.enableWebEnrichment === false) {
        const summaries = args.itemUids
          .map((uid) => candidatesByUid.get(uid))
          .filter((it): it is ContentItem => Boolean(it))
          .map((it) => ({
            uid: it.uid,
            title: it.title,
            evidenceLevel: it.evidenceLevel,
            excerpt: (it.rawText ?? '').slice(0, 420),
          }));
        return {
          ok: true,
          count: summaries.length,
          summary: `已查阅 ${summaries.length} 条缓存正文`,
          items: summaries,
        };
      }

      const readResults = await Promise.all(
        args.itemUids.map(async (uid) => {
          const item = candidatesByUid.get(uid);
          if (!item) return { uid, ok: false, error: 'Unknown itemUid' };
          if (!input.budget.consumeHttpRequests(1)) {
            return { uid, ok: false, error: 'HTTP budget reached' };
          }
          const extracted = await fetchAndExtractWebArticle(item.canonicalUrl, 7_500);
          if (extracted) {
            const cleaned = cleanTextForAgent(extracted.extracted.textContent, item.sourcePlatform);
            if (cleaned.length > (item.rawText?.length ?? 0) && cleaned.length >= 60) {
              item.rawText = cleaned;
              item.evidenceLevel = cleaned.length >= 260 ? 'full_content' : 'snippet';
            }
            if (extracted.extracted.author && !item.author) {
              item.author = extracted.extracted.author;
            }
            if (extracted.extracted.candidateImages.length > 0 && item.mediaUrls.length === 0) {
              item.mediaUrls.push(
                ...extracted.extracted.candidateImages.slice(0, 3).map((c) => c.url),
              );
            } else if (extracted.extracted.ogImage && item.mediaUrls.length === 0) {
              item.mediaUrls.push(extracted.extracted.ogImage);
            }
          }
          return {
            uid,
            ok: true,
            title: item.title,
            evidenceLevel: item.evidenceLevel,
            imageCount: item.mediaUrls.length,
            excerpt: (item.rawText ?? '').slice(0, 450),
          };
        }),
      );

      return {
        ok: true,
        count: readResults.filter((r) => r.ok).length,
        summary: `深读核验完成 ${readResults.filter((r) => r.ok).length}/${args.itemUids.length} 篇`,
        items: readResults,
      };
    },
  });

  // Tool 3: Compact editorial blueprint submission (fast, verifiable, never hits output token cap)
  registry.register({
    name: 'finalize_editorial_blueprint',
    description:
      'Commit the structured editorial blueprint: theme choice, issue title/subtitle/frogEditorNote, ordered article slots (citing verified sourceUids; combine 2-3 related UIDs to synthesize a multi-source feature), and modular inner-page blocks. Do NOT write full article paragraphs here — downstream batch writers will expand each slot from verified full text.',
    statusLabel: '正在敲定专题蓝图与模块化版面结构…',
    inputSchema: FinalizeBlueprintSchema,
    execute: (args) => {
      const invalidUids: string[] = [];
      for (const slot of args.articleSlots) {
        for (const uid of slot.sourceUids) {
          if (!candidatesByUid.has(uid)) invalidUids.push(uid);
        }
      }
      if (invalidUids.length > 0) {
        return {
          ok: false,
          error: `Unknown/unverified sourceUids: ${Array.from(new Set(invalidUids)).join(', ')}. Use ONLY exact uids returned by search_sources.`,
        };
      }

      const validArticleIds = new Set(args.articleSlots.map((s) => s.articleId));
      const normalizedBlocks: EditorialBlock[] = args.blocks.map((blk) => ({
        id: blk.id,
        kind: blk.kind,
        heading: blk.heading,
        kicker: blk.kicker,
        transitionNote: blk.transitionNote,
        articleUids: blk.articleIds.filter((id) => validArticleIds.has(id)),
        quoteText: blk.quoteText,
        quoteAttribution: blk.quoteAttribution,
        frogComment: blk.frogComment,
        accent: blk.accent,
        columns: blk.columns,
        spotKind: blk.spotKind as SpotIllustrationKind | undefined,
      }));

      const enforcedTheme = input.taskSpec.preferredThemeId ?? args.themeId;
      finalizedBlueprint = {
        themeId: enforcedTheme,
        issueTitle: args.issueTitle,
        issueSubtitle: args.issueSubtitle,
        weatherLine: args.weatherLine,
        frogEditorNote: args.frogEditorNote,
        editorialRationale: args.editorialRationale,
        articleSlots: args.articleSlots.slice(0, targetCount),
        blocks: normalizedBlocks,
      };

      return {
        ok: true,
        finalized: true,
        summary: `蓝图定稿（${finalizedBlueprint.articleSlots.length} 篇专题 + ${normalizedBlocks.length} 个版面模块）`,
      };
    },
  });

  const maxSteps = Math.min(6, input.budget.getLimits().maxAgentSteps);
  const systemPrompt = buildBlueprintSystemPrompt(input);
  const userBrief = buildBlueprintUserBrief(input, targetCount);

  const result = await runReActAgent({
    llm: input.llmClient,
    systemPrompt,
    initialMessages: [{ role: 'user', content: userBrief }],
    registry,
    tier: 'fast',
    maxSteps,
    maxTokensPerCall: 2400,
    temperature: 0.35,
    canSpendTokens: (est) => input.budget.canSpendTokens(est),
    recordTokens: (actual) => input.budget.recordTokens(actual),
    shouldStopAfterTool: (toolName, ok, output) =>
      toolName === 'finalize_editorial_blueprint' &&
      ok &&
      Boolean((output as { finalized?: boolean } | null)?.finalized),
    requireCompletionCheck: {
      isComplete: () => finalizedBlueprint !== null,
      nudgePrompt:
        input.language === 'en'
          ? 'Call `search_sources` (if you need more sources) or `finalize_editorial_blueprint` now to commit the issue structure.'
          : '请调用工具继续检索，或立即调用 `finalize_editorial_blueprint` 提交本期专题蓝图。',
    },
    convergencePrompt:
      input.language === 'en'
        ? 'Budget checkpoint: call `finalize_editorial_blueprint` right now with the best verified sources you have collected.'
        : '步数提醒：请立即基于当前已核验的最佳素材调用 `finalize_editorial_blueprint` 完成蓝图定稿。',
    hooks: {
      onStepStart: (step, total) => {
        input.budget.recordStep(step);
        const percent = Math.min(54, 10 + Math.round((step / total) * 42));
        input.emitEvent({
          type: 'task.progress',
          payload: {
            taskId: input.taskId,
            stage: step <= 2 ? 'fetching' : 'curating',
            percent,
            message: `主编小青蛙第 ${step}/${total} 步策划中：自主检索与编排结构…`,
          },
        });
      },
      onToolStart: (step, call, statusLabel) => {
        const percent = Math.min(56, 12 + Math.round((step / maxSteps) * 42));
        input.emitEvent({
          type: 'task.progress',
          payload: {
            taskId: input.taskId,
            stage: call.name === 'search_sources' ? 'fetching' : 'curating',
            percent,
            message: statusLabel ?? `正在执行 ${call.name}…`,
          },
        });
      },
      onToolEnd: (trace) => {
        input.emitEvent({
          type: 'task.progress',
          payload: {
            taskId: input.taskId,
            stage: trace.toolName === 'search_sources' ? 'fetching' : 'curating',
            percent: Math.min(58, 16 + Math.round((trace.step / maxSteps) * 42)),
            message: `【${trace.toolName}】${trace.summary}`,
          },
        });
      },
    },
  });

  return {
    blueprint: finalizedBlueprint,
    collectedItems: Array.from(candidatesByUid.values()),
    stepsUsed: result.stepsUsed,
    tokensUsed: result.tokensUsed,
  };
}

function buildBlueprintSystemPrompt(input: EditorialAgentInput): string {
  const baseStyle = buildFrogEditorialSystemPrompt(
    input.persona,
    input.personaManager,
    input.language,
  );
  const memoryLines = input.memories
    .slice(0, 8)
    .map((m) => `- [${m.category}] ${m.content}`)
    .join('\n');

  return [
    baseStyle,
    '',
    '=== LIGHTWEIGHT EDITORIAL BLUEPRINT AGENT ===',
    'Your job is fast, smart editorial research & planning — NOT writing full article bodies inside tool calls.',
    'Workflow (typically 2-4 steps):',
    '1. Call `search_sources` with crisp bilingual keywords. Evaluate results: if thin or off-topic, refine keywords/focusArea and search once more.',
    '2. Optionally call `read_article_deep` on 2-4 top leads to verify full text & visual richness.',
    '3. Call `finalize_editorial_blueprint` to lock:',
    '   - Concise issueTitle (8-22 Chinese chars or <=14 English words), issueSubtitle, and persona-authentic frogEditorNote (90-150 chars).',
    '   - Ordered `articleSlots` (1 lead + features/briefs). You MAY pass 2-3 related verified `sourceUids` in one slot to synthesize a multi-source deep feature, and specify a crisp `angle` guiding the downstream writer.',
    '   - Engaging modular `blocks` (mix `feature_spread`, `comparison_panel`, `brief_wire`, `quote_callout`, `frog_column`, `treasure_corner`).',
    'STRICT GROUNDING: Every `sourceUid` MUST come verbatim from `search_sources`.',
    memoryLines ? `\n=== USER PREFERENCES ===\n${memoryLines}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildBlueprintUserBrief(input: EditorialAgentInput, targetCount: number): string {
  const themeNote = input.taskSpec.preferredThemeId
    ? `Locked themeId: ${input.taskSpec.preferredThemeId} (MUST use this themeId)`
    : input.taskSpec.issueType === 'auto'
      ? 'Theme: auto (choose classic_newspaper / frog_zine / anime_zine matching the stories)'
      : `Preferred issueType: ${input.taskSpec.issueType}`;

  return [
    `Commission Brief — Issue #${input.issueNo}`,
    `- Requested Topic: ${input.taskSpec.topicSummary}`,
    `- Topic Tags: ${JSON.stringify(input.taskSpec.topics)}`,
    `- Target Article Slots: up to ${targetCount} curated stories (minimum 1; merge duplicates into multi-source slots where valuable)`,
    `- Target Language: ${input.language === 'en' ? 'English (en)' : 'Simplified Chinese (zh)'}`,
    `- ${themeNote}`,
    `- Active Persona: ${input.persona.name}`,
    '',
    'Start by calling `search_sources` with focused keywords, inspect relevance, deep-read key leads if helpful, then call `finalize_editorial_blueprint`.',
  ].join('\n');
}
