import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { AppSettings, ExploreTaskCreate, MemoryItem, WorkerEvent } from '@shared/types';
import { collectAllEditionArticles, type EditionPlan } from '@shared/edition';
import { runEditorialBlueprintAgent, type EditorialBlueprint } from '../agent/editorialAgent';
import {
  computeClusterKey,
  type BaseConnector,
  type ContentItem,
  type ExploreQuery,
} from '../connectors/base';
import { sanitizeBangumiSummary } from '../connectors/bangumi';
import { cleanRssSnippet } from '../connectors/rss';
import { LlmWebSearchConnector } from '../connectors/llmWebSearch';
import type { ConnectorRegistry } from '../connectors/registry';
import { fetchAndExtractWebArticle } from '../connectors/webExtractor';
import type { PaperboyDb } from '../db/client';
import { contentItems, editionItems, editions, exploreTasks, sourceStats } from '../db/schema';
import { UnifiedLlmClient } from '../llm/client';
import { processImageCandidates, type ImageTransformFn } from '../media/imageProcessor';
import type { MemoryService } from '../memory/memoryService';
import type { PersonaManager } from '../persona/loader';
import { renderEditionHtml } from '../publisher/renderEditionHtml';
import { ExploreBudgetLimiter } from './budget';
import { curateEditionPlan, scoreContentItems, type ScoredContentItem } from './curator';
import { deduplicateContentItems, type DeduplicatedItem } from './dedup';
import { planTopicSearchStrategy } from './editorialPipeline';

export interface ExplorerAgentDeps {
  db: PaperboyDb;
  assetsDir: string;
  registry: ConnectorRegistry;
  memoryService: MemoryService;
  personaManager: PersonaManager;
  getRuntimeConfig: () => {
    settings: AppSettings;
    llmApiKey: string | null;
    searchApiKey: string | null;
  };
  emitEvent: (event: WorkerEvent) => void;
  enableWebEnrichment?: boolean;
  transformImage?: ImageTransformFn;
}

export interface ExploreRunOutcome {
  editionId: string;
  issueNo: number;
  title: string;
  itemCount: number;
  tokensUsed: number;
}

export class ExplorerAgent {
  private readonly deps: ExplorerAgentDeps;

  constructor(deps: ExplorerAgentDeps) {
    this.deps = deps;
  }

  async runTask(taskId: string, spec: ExploreTaskCreate): Promise<ExploreRunOutcome | null> {
    const { db, assetsDir, registry, memoryService, personaManager, getRuntimeConfig, emitEvent } =
      this.deps;
    const { settings, llmApiKey, searchApiKey } = getRuntimeConfig();
    const persona = personaManager.load(settings.personaId);
    const llmClient = new UnifiedLlmClient(settings.llm, llmApiKey);
    const budget = new ExploreBudgetLimiter();

    await db.update(exploreTasks).set({ status: 'exploring' }).where(eq(exploreTasks.id, taskId));

    emitEvent({
      type: 'task.progress',
      payload: {
        taskId,
        stage: 'planning',
        percent: 8,
        message: `小青蛙正在背上帆布报袋，规划「${spec.topicSummary}」公开信息源采编路线…`,
      },
    });

    const targetLanguage = spec.language ?? settings.outputLanguage ?? 'zh';
    const memories = await memoryService.listActive();
    const deliveredRows = await db.select({ itemUid: editionItems.itemUid }).from(editionItems);
    const deliveredSet = new Set(deliveredRows.map((r) => r.itemUid));
    const nextIssueNo = await this.getNextIssueNo();
    const editionId = `ed_${randomUUID().slice(0, 10)}`;

    const extraConnectors: BaseConnector[] = [];
    if (settings.llm.enableWebSearch && settings.llm.searchProvider !== 'none') {
      extraConnectors.push(
        new LlmWebSearchConnector({
          searchProvider: settings.llm.searchProvider,
          searchApiKey,
          llmClient,
        }),
      );
    }

    // Stage 1: Lightweight Autonomous Blueprint Agent (when LLM is configured)
    // Plans queries, refines off-topic results, merges multi-source leads, and picks modular layout blocks.
    let agentBlueprint: EditorialBlueprint | null = null;
    let seedItems: ContentItem[] = [];
    if (llmClient.isConfigured()) {
      try {
        const agentOutcome = await runEditorialBlueprintAgent({
          taskId,
          issueNo: nextIssueNo,
          taskSpec: spec,
          language: targetLanguage,
          persona,
          personaManager,
          memories,
          deliveredSet,
          registry,
          extraConnectors,
          llmClient,
          budget,
          enableWebEnrichment: this.deps.enableWebEnrichment,
          emitEvent,
          onRecordSourceStat: (platform, domain, hits, err) =>
            this.recordSourceStat(platform, domain, hits, err),
        });
        agentBlueprint = agentOutcome.blueprint;
        seedItems = agentOutcome.collectedItems;
      } catch (error) {
        console.warn(
          '[ExplorerAgent] Blueprint agent error, continuing with deterministic search:',
          error,
        );
      }
    }

    // Stage 2: Unified Downstream Pipeline (same path for Agent-planned & offline runs!)
    // Completes any missing extraction/search -> runs resilient 3-item batch writing -> inlines images -> renders
    const plan = await this.executeEditorialPipeline({
      taskId,
      editionId,
      issueNo: nextIssueNo,
      spec,
      targetLanguage,
      memories,
      deliveredSet,
      persona,
      llmClient,
      budget,
      extraConnectors,
      seedItems,
      blueprint: agentBlueprint,
    });

    if (!plan) {
      return null;
    }

    const html = renderEditionHtml(plan, assetsDir);
    const now = new Date().toISOString();

    await db.insert(editions).values({
      id: editionId,
      issueNo: plan.issueNo,
      taskId,
      issueType: plan.issueType,
      themeId: plan.themeId,
      title: plan.title,
      planJson: JSON.stringify(plan),
      htmlPath: null,
      pdfPath: null,
      qaReportJson: null,
      status: 'rendering',
      createdAt: now,
      claimedAt: null,
    });

    const orderedArticles = [
      { section: 'lead', article: plan.leadArticle },
      ...plan.briefItems.map((article) => ({ section: 'brief', article })),
      ...plan.featureArticles.map((article) => ({ section: 'feature', article })),
      ...(plan.treasurePick ? [{ section: 'treasure', article: plan.treasurePick }] : []),
    ];

    // Record all verified source UIDs in edition_items so delivered articles aren't duplicated next run
    let rank = 0;
    const insertedUids = new Set<string>();
    for (const entry of orderedArticles) {
      const uidsToRecord =
        entry.article.sourceUids && entry.article.sourceUids.length > 0
          ? entry.article.sourceUids
          : [entry.article.itemUid];
      for (const uid of uidsToRecord) {
        if (insertedUids.has(uid)) continue;
        insertedUids.add(uid);
        await db
          .insert(editionItems)
          .values({
            editionId,
            itemUid: uid,
            sectionName: entry.section,
            rank,
          })
          .onConflictDoNothing();
        rank += 1;
      }
    }

    const totalTokensUsed = budget.getUsage().tokensUsed;
    await db
      .update(exploreTasks)
      .set({ status: 'completed', tokensUsed: totalTokensUsed })
      .where(eq(exploreTasks.id, taskId));

    emitEvent({
      type: 'task.progress',
      payload: {
        taskId,
        stage: 'rendering',
        percent: 95,
        message: '版面定稿完成，正在交由本地印刷机印制 A4 PDF…',
      },
    });

    emitEvent({
      type: 'edition.ready_to_render',
      payload: {
        editionId,
        issueNo: plan.issueNo,
        issueType: plan.issueType,
        themeId: plan.themeId,
        title: plan.title,
        html,
      },
    });

    return {
      editionId,
      issueNo: plan.issueNo,
      title: plan.title,
      itemCount: collectAllEditionArticles(plan).length,
      tokensUsed: totalTokensUsed,
    };
  }

  private async executeEditorialPipeline(ctx: {
    taskId: string;
    editionId: string;
    issueNo: number;
    spec: ExploreTaskCreate;
    targetLanguage: 'zh' | 'en';
    memories: readonly MemoryItem[];
    deliveredSet: ReadonlySet<string>;
    persona: ReturnType<PersonaManager['load']>;
    llmClient: UnifiedLlmClient;
    budget: ExploreBudgetLimiter;
    extraConnectors: readonly BaseConnector[];
    seedItems?: readonly ContentItem[];
    blueprint?: EditorialBlueprint | null;
  }): Promise<EditionPlan | null> {
    const { db, registry, personaManager, emitEvent } = this.deps;
    const {
      taskId,
      editionId,
      issueNo,
      spec,
      targetLanguage,
      memories,
      deliveredSet,
      persona,
      llmClient,
      budget,
      extraConnectors,
      seedItems = [],
      blueprint = null,
    } = ctx;

    const maxItems = Math.max(1, Math.min(20, spec.maxItems ?? 7));
    const minItems = Math.max(1, Math.min(maxItems, spec.minItems ?? 1));
    const rawCollected: ContentItem[] = [...seedItems];
    let relevanceTerms: string[] = [];

    if (!blueprint && rawCollected.length < maxItems) {
      const searchPlan = await planTopicSearchStrategy({
        topics: spec.topics,
        topicSummary: spec.topicSummary,
        language: targetLanguage,
        llmClient,
        budget,
      });
      relevanceTerms = searchPlan.relevanceTerms;

      const query: ExploreQuery = {
        topics: spec.topics,
        keywords: searchPlan.searchKeywords,
        issueType: spec.issueType,
        language: targetLanguage,
        isWildcard: searchPlan.isWildcard,
      };

      const connectors = [...registry.selectForQuery(query, 4), ...extraConnectors];
      const perConnectorLimit = Math.max(5, Math.min(12, Math.ceil(maxItems / 2) + 3));

      if (budget.consumeRound()) {
        emitEvent({
          type: 'task.progress',
          payload: {
            taskId,
            stage: 'fetching',
            percent: 32,
            message: `正在并发探索 ${connectors.length} 个公开信息源（目标 ${maxItems} 条）…`,
          },
        });

        const results = await Promise.allSettled(
          connectors.map(async (conn) => {
            if (!budget.consumeHttpRequests(1)) return [] as ContentItem[];
            const domain = spec.topics[0] ?? 'general';
            try {
              const items = await withTimeout(conn.explore(query, perConnectorLimit), 12_000);
              await this.recordSourceStat(conn.id, domain, items.length, null);
              return items;
            } catch (error) {
              const msg = error instanceof Error ? error.message : String(error);
              await this.recordSourceStat(conn.id, domain, 0, msg);
              return [] as ContentItem[];
            }
          }),
        );

        for (const r of results) {
          if (r.status === 'fulfilled') {
            rawCollected.push(...r.value);
          }
        }
      }
    }

    // Readability deep enrichment + image normalization
    if (this.deps.enableWebEnrichment !== false) {
      const enrichLimit = Math.min(maxItems + 3, 18);
      const enrichCandidates = rawCollected
        .filter(
          (item) => item.evidenceLevel !== 'full_content' || (item.rawText?.length ?? 0) < 420,
        )
        .slice(0, enrichLimit);
      await Promise.allSettled(
        enrichCandidates.map(async (item) => {
          if (!budget.consumeHttpRequests(1)) return;
          const extracted = await fetchAndExtractWebArticle(item.canonicalUrl, 7_500);
          if (!extracted) return;
          const cleaned = sanitizeExtractedBody(
            extracted.extracted.textContent,
            item.sourcePlatform,
          );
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
        }),
      );
    }

    emitEvent({
      type: 'task.progress',
      payload: {
        taskId,
        stage: 'deduplicating',
        percent: 58,
        message: '正在核验链接、过滤跑题杂讯并整理进本地持续内容池…',
      },
    });

    const deduped = deduplicateContentItems(rawCollected, deliveredSet);
    const scoredAll = scoreAndUpsertPool(deduped, spec.topics, memories);
    for (const item of scoredAll) {
      await this.upsertContentItem(item);
    }

    const scored = blueprint
      ? applyBlueprintToCandidates(scoredAll, blueprint)
      : filterRelevantItems(scoredAll, spec.topics, minItems, relevanceTerms);

    const curationPool = [...scored];
    if (!blueprint && curationPool.length < maxItems) {
      const fallbackRaw = await this.loadFallbackPoolFromDb(deliveredSet, spec.topics, memories);
      const fallback = filterRelevantItems(fallbackRaw, spec.topics, 0, relevanceTerms);
      const seen = new Set(curationPool.map((item) => item.uid));
      for (const fb of fallback) {
        if (!seen.has(fb.uid)) {
          curationPool.push(fb);
          seen.add(fb.uid);
        }
      }
    }

    if (curationPool.length < minItems) {
      await db
        .update(exploreTasks)
        .set({ status: 'completed', tokensUsed: budget.getUsage().tokensUsed })
        .where(eq(exploreTasks.id, taskId));
      const foundCount = curationPool.length;
      const reasonMsg =
        foundCount === 0
          ? `未找到与「${spec.topicSummary}」切题的公开内容（已自动拦截跑题结果，避免驴唇不对马嘴）。`
          : `本次仅检索到 ${foundCount} 条切题内容，未达到指定数量 ${minItems} 条。`;
      emitEvent({
        type: 'task.progress',
        payload: {
          taskId,
          stage: 'empty',
          percent: 100,
          message: reasonMsg,
        },
      });
      emitEvent({
        type: 'pet.react',
        payload: {
          action: 'confused',
          miniBubbleText:
            foundCount === 0
              ? (persona.delivery_lines?.empty_result ??
                `呱…这趟没捞到与「${spec.topicSummary}」真正对题的好内容，我绝不拿跑题文章凑数，换个关键词再找找？`)
              : `呱…只捞到 ${foundCount} 条切题内容，不够指定的 ${minItems} 条，换个稍宽的方向再逛？`,
          durationMs: 4500,
        },
      });
      return null;
    }

    await db.update(exploreTasks).set({ status: 'curating' }).where(eq(exploreTasks.id, taskId));

    emitEvent({
      type: 'task.progress',
      payload: {
        taskId,
        stage: 'curating',
        percent: 76,
        message: '小青蛙正在整理稿件内容并融入青蛙特色文风…',
      },
    });

    const effectiveSpec: ExploreTaskCreate = blueprint
      ? {
          ...spec,
          preferredThemeId: blueprint.themeId,
          issueType: blueprint.themeId === 'classic_newspaper' ? 'newspaper' : 'magazine',
          maxItems: Math.min(maxItems, blueprint.articleSlots.length),
        }
      : spec;

    const plan = await curateEditionPlan({
      editionId,
      issueNo,
      taskSpec: effectiveSpec,
      language: targetLanguage,
      candidates: curationPool,
      persona,
      personaManager,
      llmClient,
      budget,
      onLlmFallback: (reason) => {
        const shortReason = reason.replace(/\s+/g, ' ').slice(0, 96);
        emitEvent({
          type: 'task.progress',
          payload: {
            taskId,
            stage: 'curating',
            percent: 82,
            message: `大模型润色异常（${shortReason}），已降级清洗直排，可在「模型与密钥」测试 API 连通性…`,
          },
        });
        emitEvent({
          type: 'pet.react',
          payload: {
            action: 'confused',
            miniBubbleText: `呱…模型接口刚刚波动（${shortReason.slice(0, 42)}），这期先按清洗稿保底印出啦。`,
            durationMs: 4500,
          },
        });
      },
      onReviewStage: (report) => {
        if (!report) {
          emitEvent({
            type: 'task.progress',
            payload: {
              taskId,
              stage: 'curating',
              percent: 88,
              message: '正在执行出刊前终审检查（核对主题一致性、语言风格与青蛙口吻）…',
            },
          });
        }
      },
    });

    if (blueprint) {
      applyBlueprintMetadataToPlan(plan, blueprint);
    }

    // Verify & inline images for ALL curated articles that carry media; explicitly strip broken/unreachable
    // URLs BEFORE HTML pagination so dead images never inflate article weight into empty orphan pages!
    if (this.deps.enableWebEnrichment !== false) {
      const articles = collectAllEditionArticles(plan).slice(0, 16);
      await Promise.allSettled(
        articles.map(async (art) => {
          if (art.media.length === 0) return;
          if (!budget.consumeHttpRequests(1)) {
            art.media = [];
            return;
          }
          const { processed } = await processImageCandidates(
            art.media.map((m) => ({ url: m.url, caption: m.caption })),
            { maxImages: 1, transformImage: this.deps.transformImage },
          );
          if (processed.length > 0) {
            art.media = processed.map((p) => ({
              url: p.url,
              width: p.width,
              height: p.height,
              caption: p.caption ?? art.media[0]?.caption,
            }));
          } else {
            // Strip unreachable / tiny / SSL-failed external URLs so layout doesn't reserve phantom image space
            art.media = [];
          }
        }),
      );
    }

    return plan;
  }

  private async getNextIssueNo(): Promise<number> {
    const latest = await this.deps.db
      .select({ issueNo: editions.issueNo })
      .from(editions)
      .orderBy(desc(editions.issueNo))
      .limit(1);
    return (latest[0]?.issueNo ?? 0) + 1;
  }

  private async upsertContentItem(item: {
    uid: string;
    sourcePlatform: string;
    title: string;
    author?: string;
    canonicalUrl: string;
    publishedAt?: string;
    evidenceLevel: string;
    rawText?: string;
    mediaUrls: string[];
    tags: string[];
    clusterKey: string;
    isEvergreen: boolean;
    qualityScore: number;
    fetchedAt: string;
  }): Promise<void> {
    await this.deps.db
      .insert(contentItems)
      .values({
        uid: item.uid,
        sourcePlatform: item.sourcePlatform,
        title: item.title,
        author: item.author ?? null,
        canonicalUrl: item.canonicalUrl,
        publishedAt: item.publishedAt ?? null,
        evidenceLevel: item.evidenceLevel,
        rawText: item.rawText ?? null,
        mediaUrlsJson: JSON.stringify(item.mediaUrls),
        tagsJson: JSON.stringify(item.tags),
        clusterKey: item.clusterKey,
        isEvergreen: item.isEvergreen,
        qualityScore: item.qualityScore,
        fetchedAt: item.fetchedAt,
      })
      .onConflictDoUpdate({
        target: contentItems.uid,
        set: {
          evidenceLevel: item.evidenceLevel,
          rawText: item.rawText ?? null,
          ...(item.mediaUrls.length > 0 ? { mediaUrlsJson: JSON.stringify(item.mediaUrls) } : {}),
          ...(item.tags.length > 0 ? { tagsJson: JSON.stringify(item.tags) } : {}),
          qualityScore: item.qualityScore,
          fetchedAt: item.fetchedAt,
        },
      });
  }

  private async loadFallbackPoolFromDb(
    deliveredSet: ReadonlySet<string>,
    topics: readonly string[],
    memories: readonly MemoryItem[],
  ) {
    const rows = await this.deps.db
      .select()
      .from(contentItems)
      .orderBy(desc(contentItems.qualityScore))
      .limit(20);

    const items = rows
      .filter((r) => !deliveredSet.has(r.uid))
      .map((r) => ({
        uid: r.uid,
        sourcePlatform: r.sourcePlatform,
        title: r.title,
        author: r.author ?? undefined,
        canonicalUrl: r.canonicalUrl,
        publishedAt: r.publishedAt ?? undefined,
        fetchedAt: r.fetchedAt,
        evidenceLevel: r.evidenceLevel as ContentItem['evidenceLevel'],
        rawText: r.rawText ?? undefined,
        mediaUrls: safeParseStringArray(r.mediaUrlsJson),
        tags: safeParseStringArray(r.tagsJson),
        isEvergreen: r.isEvergreen,
        clusterKey: r.clusterKey || computeClusterKey(r.title),
        secondarySources: [],
      }));

    return scoreAndUpsertPool(items, topics, memories);
  }

  private async recordSourceStat(
    sourcePlatform: string,
    domain: string,
    hits: number,
    lastError: string | null,
  ): Promise<void> {
    const now = new Date().toISOString();
    const existing = await this.deps.db
      .select()
      .from(sourceStats)
      .where(eq(sourceStats.sourcePlatform, sourcePlatform));
    const match = existing.find((row) => row.domain === domain);

    if (match) {
      await this.deps.db
        .update(sourceStats)
        .set({
          attempts: match.attempts + 1,
          hits: match.hits + hits,
          lastError,
          updatedAt: now,
        })
        .where(and(eq(sourceStats.sourcePlatform, sourcePlatform), eq(sourceStats.domain, domain)));
    } else {
      await this.deps.db
        .insert(sourceStats)
        .values({
          sourcePlatform,
          domain,
          attempts: 1,
          hits,
          avgQuality: hits > 0 ? 70 : 0,
          lastError,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }
  }
}

function scoreAndUpsertPool(
  items: readonly DeduplicatedItem[],
  topics: readonly string[],
  memories: readonly MemoryItem[],
): ScoredContentItem[] {
  return scoreContentItems(items, topics, memories);
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => {
      rejectPromise(new Error(`Connector timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolvePromise(val);
      },
      (err) => {
        clearTimeout(timer);
        rejectPromise(err);
      },
    );
  });
}

function safeParseStringArray(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function sanitizeExtractedBody(text: string, sourcePlatform: string): string {
  const withoutRssWrapper = cleanRssSnippet(text);
  if (!withoutRssWrapper) return '';
  if (sourcePlatform.toLowerCase().includes('bangumi')) {
    return sanitizeBangumiSummary(withoutRssWrapper);
  }
  return withoutRssWrapper;
}

/**
 * Projects the Blueprint Agent's ordered slots (including multi-source syntheses) onto
 * deduplicated scored candidates so the unified batch writer expands each slot faithfully.
 */
function applyBlueprintToCandidates(
  scoredAll: readonly ScoredContentItem[],
  blueprint: EditorialBlueprint,
): ScoredContentItem[] {
  const byUid = new Map(scoredAll.map((item) => [item.uid, item]));
  const ordered: ScoredContentItem[] = [];
  const usedPrimary = new Set<string>();

  const orderedSlots = [
    ...blueprint.articleSlots.filter((s) => s.role === 'lead'),
    ...blueprint.articleSlots.filter((s) => s.role !== 'lead'),
  ];

  for (const slot of orderedSlots) {
    const resolved = slot.sourceUids
      .map((uid) => byUid.get(uid))
      .filter((it): it is ScoredContentItem => Boolean(it));
    if (resolved.length === 0) continue;
    const primary = resolved[0]!;
    if (usedPrimary.has(primary.uid)) continue;
    usedPrimary.add(primary.uid);

    const extras = resolved.slice(1);
    const mergedSecondary = [
      ...primary.secondarySources,
      ...extras.map((e) => ({ platform: e.sourcePlatform, url: e.canonicalUrl })),
    ];
    const mergedMedia = Array.from(
      new Set([...primary.mediaUrls, ...extras.flatMap((e) => e.mediaUrls)]),
    ).slice(0, 3);
    const mergedTextParts = [
      slot.angle ? `[编辑视角] ${slot.angle}` : '',
      primary.rawText ?? '',
      ...extras.map((e) =>
        e.rawText ? `【补充来源 · ${e.sourcePlatform}】${e.title}：${e.rawText.slice(0, 600)}` : '',
      ),
    ].filter(Boolean);

    ordered.push({
      ...primary,
      rawText: mergedTextParts.join('\n\n') || primary.rawText,
      mediaUrls: mergedMedia,
      secondarySources: mergedSecondary,
      evidenceLevel: resolved.some((r) => r.evidenceLevel === 'full_content')
        ? 'full_content'
        : resolved.some((r) => r.evidenceLevel === 'snippet')
          ? 'snippet'
          : 'metadata_only',
    });
  }

  return ordered.length > 0 ? ordered : [...scoredAll];
}

/**
 * Applies the Blueprint Agent's cover title, editor note, layout variants, and modular blocks
 * onto the curated EditionPlan while mapping slot articleIds to real primary itemUids.
 */
function applyBlueprintMetadataToPlan(plan: EditionPlan, blueprint: EditorialBlueprint): void {
  const slotIdToUid = new Map<string, string>();
  const slotByUid = new Map<string, EditorialBlueprint['articleSlots'][number]>();
  const orderedSlots = [
    ...blueprint.articleSlots.filter((s) => s.role === 'lead'),
    ...blueprint.articleSlots.filter((s) => s.role !== 'lead'),
  ];

  for (const slot of orderedSlots) {
    const primaryUid = slot.sourceUids[0];
    if (primaryUid) {
      slotIdToUid.set(slot.articleId, primaryUid);
      slotByUid.set(primaryUid, slot);
    }
  }

  if (blueprint.issueTitle) plan.title = blueprint.issueTitle;
  if (blueprint.issueSubtitle) plan.subtitle = blueprint.issueSubtitle;
  if (blueprint.frogEditorNote) plan.frogEditorNote = blueprint.frogEditorNote;
  if (blueprint.weatherLine) plan.weatherLine = blueprint.weatherLine;
  if (blueprint.editorialRationale) plan.editorialRationale = blueprint.editorialRationale;

  const allArticles = collectAllEditionArticles(plan);
  const validUids = new Set(allArticles.map((a) => a.itemUid));
  for (const art of allArticles) {
    const slot = slotByUid.get(art.itemUid);
    if (!slot) continue;
    if (slot.sourceUids.length > 1) art.sourceUids = [...slot.sourceUids];
    if (slot.layoutVariant) art.layoutVariant = slot.layoutVariant;
    if (slot.spotKind) art.spotKind = slot.spotKind;
  }

  if (blueprint.blocks.length > 0) {
    plan.blocks = blueprint.blocks.map((blk) => ({
      ...blk,
      articleUids: blk.articleUids
        .map((id) => slotIdToUid.get(id) ?? id)
        .filter((uid) => validUids.has(uid)),
    }));
  }
}

const DOMAIN_RELEVANCE_KEYWORDS: Array<{ match: RegExp; signals: string[] }> = [
  {
    match: /(独立游戏|游戏|steam|像素|indie|game)/i,
    signals: [
      'steam',
      'indie',
      'game',
      'gaming',
      'pixel',
      'rpg',
      'roguelike',
      '游戏',
      '独立游戏',
      '像素',
      '试玩',
      'demo',
      'playtest',
      'studio',
      'nintendo',
      'itch',
    ],
  },
  {
    match: /(动漫|番剧|新番|二次元|漫画|anime|manga|bangumi)/i,
    signals: [
      'bangumi',
      'bgm.tv',
      'anime',
      'manga',
      '动漫',
      '番剧',
      '新番',
      '二次元',
      '漫画',
      '动画',
      '声优',
      '季播',
      '剧场版',
      'otaku',
    ],
  },
  {
    match: /(科技|开源|编程|ai|github|code|tech)/i,
    signals: [
      'github',
      'open source',
      '开源',
      '科技',
      'ai',
      'llm',
      'typescript',
      'javascript',
      'rust',
      'python',
      'sqlite',
      'linux',
      'web',
      'dev',
      'software',
      'arxiv',
      'compiler',
      'database',
      'local-first',
      'tool',
    ],
  },
  {
    match: /(设计|创意|美术|插画|排版|摄影|design|creative|art)/i,
    signals: [
      'design',
      'creative',
      'art',
      'typography',
      'print',
      'zine',
      'illustration',
      'photo',
      '设计',
      '创意',
      '排版',
      '插画',
      '美术',
      '建筑',
      '摄影',
      '字体',
    ],
  },
];

export function filterRelevantItems(
  items: readonly ScoredContentItem[],
  topics: readonly string[],
  _minKeep: number,
  extraRelevanceTerms: readonly string[] = [],
): ScoredContentItem[] {
  const joinedTopics = topics.join(' ').trim();
  if (!joinedTopics || /(随缘|寻宝|探索|random|discover)/i.test(joinedTopics)) {
    return [...items];
  }

  const expandedSignals = new Set<string>();
  for (const tok of joinedTopics.toLowerCase().split(/[\s,，、×/+：:·（）()]+/)) {
    if (tok.length >= 2) expandedSignals.add(tok);
  }
  for (const extra of extraRelevanceTerms) {
    const clean = extra.trim().toLowerCase();
    if (clean.length >= 2) expandedSignals.add(clean);
  }
  for (const rule of DOMAIN_RELEVANCE_KEYWORDS) {
    if (rule.match.test(joinedTopics)) {
      for (const sig of rule.signals) expandedSignals.add(sig);
    }
  }
  if (expandedSignals.size === 0) return [...items];

  const signals = Array.from(expandedSignals);
  return items.filter((item) => {
    const hay =
      `${item.title} ${item.sourcePlatform} ${item.tags.join(' ')} ${(item.rawText ?? '').slice(0, 600)}`.toLowerCase();
    return signals.some((sig) => hay.includes(sig));
  });
}
