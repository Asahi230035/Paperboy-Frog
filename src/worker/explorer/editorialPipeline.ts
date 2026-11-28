import { z } from 'zod';
import {
  EditionPlanSchema,
  isMostlyEnglish,
  validateEditionPlanBindings,
  type AllowedSourceReference,
  type EditionArticle,
  type EditionPlan,
} from '@shared/edition';
import type { EditorialLanguage, ExploreTaskCreate } from '@shared/types';
import { computeContentRichnessUnits } from '../connectors/webExtractor';
import type { UnifiedLlmClient } from '../llm/client';
import type { PersonaConfig, PersonaManager } from '../persona/loader';
import type { ExploreBudgetLimiter } from './budget';
import type { ScoredContentItem } from './curator';

export type EditorialSlotRole = 'lead' | 'brief' | 'feature' | 'treasure';

export interface TopicSearchPlan {
  isWildcard: boolean;
  zhKeywords: string[];
  enKeywords: string[];
  searchKeywords: string[];
  relevanceTerms: string[];
}

const TopicSearchPlanLlmSchema = z.object({
  zhKeywords: z.array(z.string().trim().min(1).max(40)).max(6).default([]),
  enKeywords: z.array(z.string().trim().min(1).max(60)).max(6).default([]),
  relevanceTerms: z.array(z.string().trim().min(1).max(40)).max(14).default([]),
});

export const EnrichedArticleItemSchema = z.object({
  itemUid: z.string().trim().min(1),
  isOnTopic: z.boolean().default(true),
  relevanceScore: z.number().min(0).max(100).default(80),
  eyebrow: z.string().trim().min(1).max(75),
  headline: z.string().trim().min(1).max(155),
  deck: z.string().trim().max(300).optional(),
  paragraphs: z.array(z.string().trim().min(1).max(1350)).min(1).max(4),
  pullQuote: z.string().trim().max(300).optional(),
  frogTake: z.string().trim().max(260).optional(),
});
export type EnrichedArticleItem = z.infer<typeof EnrichedArticleItemSchema>;

const LenientBatchEnvelopeSchema = z.object({
  issueTitle: z.unknown().optional(),
  issueSubtitle: z.unknown().optional(),
  frogEditorNote: z.unknown().optional(),
  articles: z.array(z.unknown()).default([]),
});

function trimOptionalString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const cleaned = val.trim();
  if (!cleaned) return undefined;
  return cleaned.length <= maxLen ? cleaned : cleaned.slice(0, maxLen).trim();
}

/**
 * Normalizes a single LLM-returned article object with safe length clamping so one slightly
 * over-long field (e.g. a 275-char frogTake) never throws away the entire enrichment batch.
 */
function parseEnrichedArticleResilient(raw: unknown): EnrichedArticleItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const itemUid = trimOptionalString(rec.itemUid, 120);
  const headline = trimOptionalString(rec.headline ?? rec.title, 155);
  const eyebrow = trimOptionalString(rec.eyebrow, 75) ?? '精选';
  const rawParas = Array.isArray(rec.paragraphs)
    ? rec.paragraphs
        .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
        .slice(0, 4)
        .map((p) => p.trim().slice(0, 1350))
    : typeof rec.paragraphs === 'string' && rec.paragraphs.trim()
      ? [rec.paragraphs.trim().slice(0, 1350)]
      : [];
  if (!itemUid || !headline || rawParas.length === 0) return null;

  const normalized = {
    itemUid,
    isOnTopic: typeof rec.isOnTopic === 'boolean' ? rec.isOnTopic : true,
    relevanceScore:
      typeof rec.relevanceScore === 'number' && Number.isFinite(rec.relevanceScore)
        ? Math.max(0, Math.min(100, rec.relevanceScore))
        : 80,
    eyebrow,
    headline,
    deck: trimOptionalString(rec.deck, 300),
    paragraphs: rawParas,
    pullQuote: trimOptionalString(rec.pullQuote, 300),
    frogTake: trimOptionalString(rec.frogTake, 260),
  };

  const parsed = EnrichedArticleItemSchema.safeParse(normalized);
  return parsed.success ? parsed.data : null;
}

const FinalReviewPatchSchema = z.object({
  approved: z.boolean().default(true),
  reviewNotes: z.string().trim().max(300).optional(),
  issueTitle: z.string().trim().min(2).max(120).optional(),
  issueSubtitle: z.string().trim().min(4).max(300).optional(),
  frogEditorNote: z.string().trim().min(15).max(460).optional(),
  articlePatches: z
    .array(
      z.object({
        itemUid: z.string().trim().min(1),
        eyebrow: z.string().trim().min(1).max(75).optional(),
        headline: z.string().trim().min(1).max(155).optional(),
        deck: z.string().trim().max(300).optional(),
        paragraphs: z.array(z.string().trim().min(1).max(1350)).min(1).max(4).optional(),
        pullQuote: z.string().trim().max(300).optional(),
        frogTake: z.string().trim().max(260).optional(),
      }),
    )
    .default([]),
});

export interface EditionAuditReport {
  passed: boolean;
  bindingErrors: string[];
  languageMismatchUids: string[];
  thinArticleUids: string[];
  missingFrogVoiceUids: string[];
  topicAligned: boolean;
  llmReviewApplied: boolean;
  reviewNotes?: string;
}

const BUILTIN_TOPIC_KEYWORDS: Record<string, { zh: string[]; en: string[] }> = {
  科技与开源: {
    zh: ['科技', '开源', '人工智能', '编程'],
    en: ['open source', 'typescript', 'ai', 'software engineering'],
  },
  独立游戏: {
    zh: ['独立游戏', '像素游戏', 'Steam'],
    en: ['indie game', 'pixel art', 'steam indie'],
  },
  动漫与新番: {
    zh: ['动漫', '新番', '番剧', '作画'],
    en: ['anime', 'manga', 'japanese animation'],
  },
  设计与创意: {
    zh: ['设计', '创意', '排版', '视觉艺术'],
    en: ['design', 'creative web', 'typography', 'illustration'],
  },
  随缘寻宝: {
    zh: ['独立创作', '开源', '创意'],
    en: ['indie', 'open source', 'creative'],
  },
};

export function isWildcardTopics(topics: readonly string[]): boolean {
  const joined = topics.join(' ').trim();
  return !joined || /(随缘|寻宝|探索|random|discover)/i.test(joined);
}

/**
 * Splits a user's topic string into meaningful Chinese and Latin search/relevance tokens.
 */
function extractBaselineTopicTokens(topics: readonly string[]): {
  zh: string[];
  en: string[];
  relevance: string[];
} {
  const zh: string[] = [];
  const en: string[] = [];
  const relevance: string[] = [];

  for (const rawTopic of topics) {
    const topic = rawTopic.trim();
    if (!topic) continue;

    const builtin = BUILTIN_TOPIC_KEYWORDS[topic];
    if (builtin) {
      zh.push(...builtin.zh);
      en.push(...builtin.en);
      relevance.push(topic, ...builtin.zh, ...builtin.en);
      continue;
    }

    relevance.push(topic);
    if (/[\u4e00-\u9fff]/.test(topic)) {
      zh.push(topic);
      // Extract 2+ char Chinese segments and Latin sub-tokens (e.g. "AI Agent 框架" -> "ai", "agent", "框架")
      const latinTokens = topic.match(/[A-Za-z][A-Za-z0-9.+-]{1,}/g) ?? [];
      en.push(...latinTokens);
      relevance.push(...latinTokens);

      const segments = topic
        .split(/[\s,，、×/+：:·（）()]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      relevance.push(...segments);
      for (const seg of segments) {
        if (/[\u4e00-\u9fff]/.test(seg) && !zh.includes(seg)) {
          zh.push(seg);
        }
      }
    } else {
      en.push(topic);
      const words = topic
        .split(/[\s,，、×/+]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 2);
      relevance.push(...words);
    }
  }

  return {
    zh: Array.from(new Set(zh)).slice(0, 6),
    en: Array.from(new Set(en)).slice(0, 6),
    relevance: Array.from(new Set(relevance.map((t) => t.toLowerCase()))).slice(0, 16),
  };
}

/**
 * Stage 1: Plans multilingual search keywords & relevance signals for the user's exact topic.
 * When an LLM API is configured, translates custom Chinese/English topics into focused bilingual
 * search queries so both English APIs (GitHub/HN/arXiv/Reddit) and multilingual news search stay on-topic.
 */
export async function planTopicSearchStrategy(input: {
  topics: readonly string[];
  topicSummary: string;
  language: EditorialLanguage;
  llmClient: UnifiedLlmClient | null;
  budget: ExploreBudgetLimiter;
}): Promise<TopicSearchPlan> {
  const wildcard = isWildcardTopics(input.topics);
  const baseline = extractBaselineTopicTokens(input.topics);

  if (!wildcard && input.llmClient?.isConfigured() && input.budget.canSpendTokens(1200)) {
    try {
      const res = await input.llmClient.completeJson(
        {
          systemPrompt:
            'You are a precision bilingual research query planner. Return strict JSON only.',
          userPrompt: [
            `User requested topic: "${input.topicSummary}" (topics: ${JSON.stringify(input.topics)})`,
            `Target publication language: ${input.language}`,
            'Generate focused search keywords so web search and developer/news APIs return ONLY articles directly matching this exact topic.',
            'Output JSON: { "zhKeywords": string[], "enKeywords": string[], "relevanceTerms": string[] }',
            'Rules:',
            '- zhKeywords: 2-4 crisp Chinese search terms closely matching the topic.',
            '- enKeywords: 2-4 accurate English translations/search phrases for the topic (never generic filler like "news" or "general").',
            '- relevanceTerms: 6-12 core Chinese + English terms/synonyms that an on-topic article should contain.',
          ].join('\n'),
          tier: 'fast',
          maxTokens: 450,
          temperature: 0.2,
        },
        TopicSearchPlanLlmSchema,
      );
      input.budget.recordTokens(res.tokensUsed);

      const zhKeywords = Array.from(new Set([...baseline.zh, ...res.data.zhKeywords])).slice(0, 6);
      const enKeywords = Array.from(new Set([...baseline.en, ...res.data.enKeywords])).slice(0, 6);
      const relevanceTerms = Array.from(
        new Set([
          ...baseline.relevance,
          ...res.data.zhKeywords.map((k) => k.toLowerCase()),
          ...res.data.enKeywords.map((k) => k.toLowerCase()),
          ...res.data.relevanceTerms.map((k) => k.toLowerCase()),
        ]),
      ).slice(0, 24);

      const searchKeywords = Array.from(
        new Set(
          input.language === 'zh' ? [...zhKeywords, ...enKeywords] : [...enKeywords, ...zhKeywords],
        ),
      ).slice(0, 8);

      return {
        isWildcard: false,
        zhKeywords,
        enKeywords,
        searchKeywords,
        relevanceTerms,
      };
    } catch {
      // Fall back cleanly to deterministic baseline keywords
    }
  }

  const searchKeywords = Array.from(
    new Set(
      input.language === 'zh' ? [...baseline.zh, ...baseline.en] : [...baseline.en, ...baseline.zh],
    ),
  ).slice(0, 8);

  return {
    isWildcard: wildcard,
    zhKeywords: baseline.zh,
    enKeywords: baseline.en,
    searchKeywords,
    relevanceTerms: baseline.relevance,
  };
}

/**
 * Builds a rich system prompt combining the active frog persona's voice rules with language-native
 * editorial writing craft (Chinese journalism/zine vs Anglo-American editorial English).
 */
export function buildFrogEditorialSystemPrompt(
  persona: PersonaConfig,
  personaManager: PersonaManager,
  language: EditorialLanguage,
): string {
  const basePrompt = personaManager.buildEditorNoteSystemPrompt(persona);
  const rules = persona.voice_rules.map((r, i) => `${i + 1}. ${r}`).join('\n');

  if (language === 'en') {
    return [
      `You are the Editor-in-Chief frog of "Paperboy Frog Press", embodying the persona "${persona.name}" (${persona.description}).`,
      `Persona voice & character guidelines (adapt authentically into idiomatic English):\n${rules}`,
      `Editorial craft rules:`,
      `- Write in vivid, idiomatic Anglo-American editorial English (Guardian broadsheet / New Yorker / Kinfolk cadence). Never produce robotic bullet stubs or awkward literal translations.`,
      `- Preserve concrete facts, names, versions, metrics, creative techniques, and context from the verified source excerpt. Never fabricate unseen claims or URLs.`,
      `- Infuse every article's "frogTake" and the issue's "frogEditorNote" with warm, unmistakable frog-editor personality (e.g., cozy desk-lamp observations, occasional light "ribbit" / witty red-pen aside / vintage pressman charm depending on the persona).`,
    ].join('\n\n');
  }

  return [
    basePrompt,
    `中文报刊/杂志深度撰稿规范：`,
    `- 行文讲究纸质报刊与精品独立杂志的叙事质感：具体、耐读、有细节、有节奏，拒绝干瘪一句话摘要、AI 腔与生硬翻译腔。`,
    `- 每一条非 metadata_only 稿件必须把“来龙去脉 + 素材里的具体亮点/数据/技术或作品细节 + 对读者的实际看点与启发”写透；保留必要的专有名词与原始事实，绝不脑补素材外信息。`,
    `- 每一条稿件的「frogTake（青蛙短评）」与卷首「frogEditorNote」必须鲜活体现当前性格「${persona.name}」的独特语言风格与青蛙送报员画面感（如桌角油灯、帆布报袋、红笔勾画、轻快“呱”声等，克制自然不油腻）。`,
  ].join('\n\n');
}

export interface EditorialEnrichmentResult {
  issueTitle?: string;
  issueSubtitle?: string;
  frogEditorNote?: string;
  enrichedByUid: Map<string, EnrichedArticleItem>;
  llmUsed: boolean;
}

function buildUnifiedWritingRules(input: {
  isEn: boolean;
  wildcard: boolean;
  topicSummary: string;
  personaName: string;
  includeIssueMeta: boolean;
}): string[] {
  const { isEn, wildcard, topicSummary, personaName, includeIssueMeta } = input;
  if (isEn) {
    return [
      `1. TOPIC RELEVANCE CHECK: For each item, set "isOnTopic" (boolean) and "relevanceScore" (0-100) measuring how closely it matches "${topicSummary}"${wildcard ? ' (open serendipitous discovery, so broad interesting picks are on-topic)' : ' (mark clearly unrelated articles as isOnTopic=false, relevanceScore<35)'}.`,
      `2. SUBSTANTIVE PROSE (NO SHALLOW BLURBS — APPLY EQUALLY TO EVERY BATCH):`,
      `   - slotRole="lead" (when evidenceLevel != "metadata_only"): write 2-3 substantive paragraphs totaling 220-360 words (~1300-2100 chars) unfolding background, concrete details/numbers/mechanics from the excerpt, and why it matters; plus a crisp "deck", an editorial "pullQuote", and a charming "frogTake".`,
      `   - slotRole="feature" (when evidenceLevel != "metadata_only"): write 2-3 detailed paragraphs totaling 150-260 words (~900-1500 chars) explaining specifics, nuance, and reader value; plus "deck" and a distinct "frogTake".`,
      `   - slotRole="brief" or "treasure": write 1-2 information-dense paragraphs (65-115 words) with concrete specifics + a snappy "frogTake".`,
      `   - CRITICAL anti-hallucination rule: if evidenceLevel == "metadata_only", paragraphs MUST stay 1 concise cue under 155 characters with zero invented details, plus a short honest "frogTake". Strip any scraper/forum noise.`,
      `3. FROG VOICE: Every single article MUST include a lively, persona-authentic "frogTake" (1-2 sentences) in natural English matching "${personaName}".`,
      ...(includeIssueMeta
        ? [
            `4. ISSUE META: Write a bespoke 80-120 word "frogEditorNote" referencing this exact topic and stories. "issueTitle" (<= 16 words) and "issueSubtitle" MUST directly reflect "${topicSummary}".`,
          ]
        : []),
    ];
  }

  return [
    `1. 主题强对齐核验：为每条素材评估 isOnTopic（boolean）与 relevanceScore（0-100）${wildcard ? '（本次为随缘寻宝，高质量有趣条目均视为切题）' : `；若与「${topicSummary}」明显无关，请如实标为 isOnTopic=false 且 relevanceScore<35`}。`,
    `2. 去杂扩写与深度叙述（每一批次标准完全一致，绝不敷衍简写）：`,
    `   - 先去除原文里的时间戳、按钮文案、论坛水词与乱码杂质，再提炼核心事实；`,
    `   - slotRole="lead"（非 metadata_only）：写 2-3 段丰满深入的报刊正文，总字数 380-620 字（每段 140-220 字），完整交代来龙去脉、素材里的具体案例/数据/技术或作品细节以及值得关注的理由；必须提供导语 deck、高亮引语 pullQuote 和青蛙短评 frogTake。`,
    `   - slotRole="feature"（非 metadata_only）：写 2-3 段内容扎实的报道或评析，总字数 260-460 字（每段 120-190 字），把核心信息、关键亮点与读者看点讲透；必须提供 deck 与青蛙短评 frogTake。`,
    `   - slotRole="brief" 或 "treasure"：写 1-2 段高密度具体解读（110-180 字，讲清做了什么、具体亮点在哪、适合谁），并附带一条鲜活的青蛙短评 frogTake。`,
    `   - 反幻觉红线：若某条目 evidenceLevel 为 "metadata_only"，paragraphs 严格限制为 1 段不超过 150 字的克制线索说明，绝不编造原文未给出的细节，但仍可附上贴合性格的诚实 frogTake。`,
    `3. 青蛙特色语言风格：每一条稿件都要有独具「${personaName}」口吻的 frogTake（1-2 句，鲜活具体，禁止千篇一律）。`,
    ...(includeIssueMeta
      ? [
          `4. 卷首与期名：issueTitle（建议 8-22 字，凝练有刊物感）、issueSubtitle（<= 80 字）与 frogEditorNote（100-160 字）必须紧扣「${topicSummary}」与本期真实内容。`,
        ]
      : []),
  ];
}

/**
 * Stage 2: Dedicated API enrichment module.
 * Sends fetched search items to the configured LLM API in resilient 3-article batches using ONE
 * unified writing standard so later articles are just as rich and specific as the opening batch.
 */
export async function enrichCandidatesWithLlm(input: {
  candidates: readonly ScoredContentItem[];
  slotRoles: readonly EditorialSlotRole[];
  taskSpec: ExploreTaskCreate;
  publicationLabel: string;
  language: EditorialLanguage;
  persona: PersonaConfig;
  personaManager: PersonaManager;
  llmClient: UnifiedLlmClient | null;
  budget: ExploreBudgetLimiter;
  onLlmFallback?: (reason: string) => void;
}): Promise<EditorialEnrichmentResult> {
  const {
    candidates,
    slotRoles,
    taskSpec,
    publicationLabel,
    language,
    persona,
    personaManager,
    llmClient,
    budget,
  } = input;

  const enrichedByUid = new Map<string, EnrichedArticleItem>();
  if (!llmClient?.isConfigured() || !budget.canSpendTokens(4500)) {
    return { enrichedByUid, llmUsed: false };
  }

  const isEn = language === 'en';
  const wildcard = isWildcardTopics(taskSpec.topics);
  const systemPrompt = buildFrogEditorialSystemPrompt(persona, personaManager, language);
  const batchSize = 3;

  let issueTitle: string | undefined;
  let issueSubtitle: string | undefined;
  let frogEditorNote: string | undefined;
  let llmUsed = false;
  let lastErrorReason: string | undefined;

  for (let offset = 0; offset < candidates.length; offset += batchSize) {
    const isFirstBatch = offset === 0;
    if (!isFirstBatch && !budget.canSpendTokens(3500)) break;

    const slice = candidates.slice(offset, offset + batchSize);
    const batchPayload = slice.map((it, localIdx) => ({
      itemUid: it.uid,
      slotRole: slotRoles[offset + localIdx] ?? 'feature',
      platform: it.sourcePlatform,
      author: it.author ?? '',
      publishedAt: it.publishedAt ?? '',
      title: it.title,
      evidenceLevel: it.evidenceLevel,
      excerpt: (it.rawText ?? '').slice(0, 2400),
    }));

    const rules = buildUnifiedWritingRules({
      isEn,
      wildcard,
      topicSummary: taskSpec.topicSummary,
      personaName: persona.name,
      includeIssueMeta: isFirstBatch,
    });

    const userPrompt = isEn
      ? [
          isFirstBatch
            ? `You are curating & enriching "${publicationLabel}" for the user's exact requested topic: "${taskSpec.topicSummary}".`
            : `Continue enriching the next ${slice.length} articles for "${publicationLabel}" on topic "${taskSpec.topicSummary}" with the EXACT SAME editorial depth.`,
          `Target Output Language: ENGLISH. Output strict JSON ONLY.`,
          ...rules,
          isFirstBatch
            ? `JSON Schema: { "issueTitle": string, "issueSubtitle": string, "frogEditorNote": string, "articles": [{ "itemUid": string, "isOnTopic": boolean, "relevanceScore": number, "eyebrow": string, "headline": string, "deck"?: string, "paragraphs": string[], "pullQuote"?: string, "frogTake": string }] }`
            : `JSON Schema: { "articles": [{ "itemUid": string, "isOnTopic": boolean, "relevanceScore": number, "eyebrow": string, "headline": string, "deck"?: string, "paragraphs": string[], "pullQuote"?: string, "frogTake": string }] }`,
          `Verified Candidate Pool:\n${JSON.stringify(batchPayload, null, 2)}`,
        ].join('\n')
      : [
          isFirstBatch
            ? `请为本期「${publicationLabel}」执行【内容去杂 + 深度扩写 + 主题核验 + 青蛙风格润色】，用户指定主题：「${taskSpec.topicSummary}」。`
            : `请继续为主题「${taskSpec.topicSummary}」的「${publicationLabel}」以同等深度撰写后续 ${slice.length} 篇简体中文稿件。`,
          `目标语言：简体中文（外文素材须自然编译并保留关键专有名词）。只输出严格 JSON。`,
          ...rules,
          isFirstBatch
            ? `JSON 结构：{ "issueTitle": string, "issueSubtitle": string, "frogEditorNote": string, "articles": [{ "itemUid": string, "isOnTopic": boolean, "relevanceScore": number, "eyebrow": string, "headline": string, "deck"?: string, "paragraphs": string[], "pullQuote"?: string, "frogTake": string }] }`
            : `JSON 结构：{ "articles": [{ "itemUid": string, "isOnTopic": boolean, "relevanceScore": number, "eyebrow": string, "headline": string, "deck"?: string, "paragraphs": string[], "pullQuote"?: string, "frogTake": string }] }`,
          `已核验候选素材池：\n${JSON.stringify(batchPayload, null, 2)}`,
        ].join('\n');

    try {
      const res = await llmClient.completeJson(
        {
          systemPrompt,
          userPrompt,
          tier: 'strong',
          maxTokens: isFirstBatch ? 5600 : 5200,
        },
        LenientBatchEnvelopeSchema,
      );
      budget.recordTokens(res.tokensUsed);

      if (isFirstBatch) {
        const safeTitle = trimOptionalString(res.data.issueTitle, 120);
        const safeSub = trimOptionalString(res.data.issueSubtitle, 300);
        const safeNote = trimOptionalString(res.data.frogEditorNote, 460);
        if (safeTitle && safeTitle.length >= 2) issueTitle = safeTitle;
        if (safeSub && safeSub.length >= 4) issueSubtitle = safeSub;
        if (safeNote && safeNote.length >= 15) frogEditorNote = safeNote;
      }

      let batchCount = 0;
      for (const rawArt of res.data.articles) {
        const parsedArt = parseEnrichedArticleResilient(rawArt);
        if (parsedArt) {
          enrichedByUid.set(parsedArt.itemUid, parsedArt);
          llmUsed = true;
          batchCount += 1;
        }
      }
      if (isFirstBatch && batchCount === 0) {
        lastErrorReason = '首轮润色返回空稿件列表';
      }
    } catch (error) {
      lastErrorReason = error instanceof Error ? error.message : String(error);
      console.warn(`[editorialPipeline] Enrichment batch offset=${offset} failed:`, error);
    }
  }

  if (!llmUsed && lastErrorReason) {
    input.onLlmFallback?.(lastErrorReason);
  }

  return {
    issueTitle,
    issueSubtitle,
    frogEditorNote,
    enrichedByUid,
    llmUsed,
  };
}

function listAllPlanArticlesWithRoles(
  plan: EditionPlan,
): Array<{ role: EditorialSlotRole; article: EditionArticle }> {
  return [
    { role: 'lead', article: plan.leadArticle },
    ...plan.briefItems.map((article) => ({ role: 'brief' as const, article })),
    ...plan.featureArticles.map((article) => ({ role: 'feature' as const, article })),
    ...(plan.treasurePick ? [{ role: 'treasure' as const, article: plan.treasurePick }] : []),
  ];
}

function hasLanguageMismatch(article: EditionArticle, language: EditorialLanguage): boolean {
  const body = article.paragraphs.join(' ');
  const cjkCount = (body.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const asciiCount = (body.match(/[A-Za-z]/g) ?? []).length;

  if (language === 'zh') {
    // Flag untranslated English-heavy body when Chinese output was requested
    return asciiCount > 40 && cjkCount < 12;
  }
  // Flag untranslated CJK-heavy headline or body when English output was requested
  const titleCjk = (article.title.match(/[\u4e00-\u9fff]/g) ?? []).length;
  return cjkCount > 12 || titleCjk > 6;
}

function minBodyLengthForRole(role: EditorialSlotRole, language: EditorialLanguage): number {
  if (language === 'en') {
    if (role === 'lead') return 650;
    if (role === 'feature') return 450;
    return 140;
  }
  if (role === 'lead') return 320;
  if (role === 'feature') return 220;
  return 85;
}

/**
 * Programmatic editorial audit verifying source bindings, target language consistency,
 * role-calibrated narrative richness (only when verified source text is rich enough to expand),
 * frog persona commentary, and topic alignment.
 */
export function auditEditionPlan(
  plan: EditionPlan,
  taskSpec: ExploreTaskCreate,
  allowedPool: readonly AllowedSourceReference[],
  expectFrogVoice: boolean,
  sourceRichnessByUid?: ReadonlyMap<string, number>,
): EditionAuditReport {
  const binding = validateEditionPlanBindings(plan, allowedPool);
  const entries = listAllPlanArticlesWithRoles(plan);
  const languageMismatchUids: string[] = [];
  const thinArticleUids: string[] = [];
  const missingFrogVoiceUids: string[] = [];

  for (const { role, article: art } of entries) {
    if (hasLanguageMismatch(art, plan.language)) {
      languageMismatchUids.push(art.itemUid);
    }
    const bodyLen = art.paragraphs.reduce((acc, p) => acc + p.trim().length, 0);
    const roleMinLen = minBodyLengthForRole(role, plan.language);
    const sourceUnits = sourceRichnessByUid?.get(art.itemUid);
    // Cap required expansion length against actual verified source richness so we never force hallucination
    const effectiveMinLen =
      sourceUnits !== undefined
        ? Math.min(roleMinLen, Math.max(85, Math.floor(sourceUnits * 0.72)))
        : roleMinLen;
    const sourceHasEnoughDepth =
      art.evidenceLevel === 'full_content' ||
      (art.evidenceLevel === 'snippet' && (sourceUnits === undefined || sourceUnits >= 220));
    if (art.evidenceLevel !== 'metadata_only' && sourceHasEnoughDepth && bodyLen < effectiveMinLen) {
      thinArticleUids.push(art.itemUid);
    }
    if (expectFrogVoice && !art.frogTake?.trim()) {
      missingFrogVoiceUids.push(art.itemUid);
    }
  }

  const wildcard = isWildcardTopics(taskSpec.topics);
  const topicHay =
    `${plan.title} ${plan.subtitle} ${plan.topicBanner} ${plan.frogEditorNote}`.toLowerCase();
  const baselineTokens = extractBaselineTopicTokens(taskSpec.topics).relevance;
  const topicAligned =
    wildcard || baselineTokens.length === 0 || baselineTokens.some((tok) => topicHay.includes(tok));

  const passed =
    binding.valid &&
    languageMismatchUids.length === 0 &&
    thinArticleUids.length === 0 &&
    missingFrogVoiceUids.length === 0 &&
    topicAligned;

  return {
    passed,
    bindingErrors: binding.errors,
    languageMismatchUids,
    thinArticleUids,
    missingFrogVoiceUids,
    topicAligned,
    llmReviewApplied: false,
  };
}

function applyArticlePatch(
  article: EditionArticle,
  patch: z.infer<typeof FinalReviewPatchSchema>['articlePatches'][number],
  language: EditorialLanguage,
): EditionArticle {
  const nextTitle = patch.headline?.trim() ? patch.headline.trim().slice(0, 155) : article.title;
  let nextParagraphs = article.paragraphs;
  if (patch.paragraphs && patch.paragraphs.length > 0) {
    if (article.evidenceLevel === 'metadata_only') {
      nextParagraphs = [patch.paragraphs[0]!.slice(0, 160)];
    } else {
      nextParagraphs = patch.paragraphs;
    }
  }

  return {
    ...article,
    eyebrow: patch.eyebrow?.trim() || article.eyebrow,
    title: nextTitle,
    deck: patch.deck?.trim() || article.deck,
    paragraphs: nextParagraphs,
    pullQuote: patch.pullQuote?.trim() || article.pullQuote,
    frogTake: patch.frogTake?.trim() || article.frogTake,
    isEnglishTitle: language === 'en' || isMostlyEnglish(nextTitle),
  };
}

/**
 * Stage 2B: Targeted Quality & Richness Self-Check Loop.
 * Audits every article against role-calibrated depth, target language, frog persona voice, and
 * topic alignment. Skips redundant LLM calls when everything already passes; otherwise sends ONLY
 * the offending articles with their full verified excerpts for targeted repair (up to 2 passes).
 */
export async function reviewEditionBeforeTemplate(input: {
  draftPlan: EditionPlan;
  taskSpec: ExploreTaskCreate;
  candidates: readonly ScoredContentItem[];
  persona: PersonaConfig;
  personaManager: PersonaManager;
  llmClient: UnifiedLlmClient | null;
  budget: ExploreBudgetLimiter;
  llmEnrichmentUsed: boolean;
}): Promise<{ plan: EditionPlan; report: EditionAuditReport }> {
  const {
    draftPlan,
    taskSpec,
    candidates,
    persona,
    personaManager,
    llmClient,
    budget,
    llmEnrichmentUsed,
  } = input;

  const allowedPool: AllowedSourceReference[] = candidates.map((s) => ({
    uid: s.uid,
    canonicalUrl: s.canonicalUrl,
    evidenceLevel: s.evidenceLevel,
  }));
  const candidateByUid = new Map(candidates.map((c) => [c.uid, c]));
  const sourceRichnessByUid = new Map(
    candidates.map((c) => [c.uid, computeContentRichnessUnits(c.rawText ?? '')]),
  );

  let currentPlan = draftPlan;
  let report = auditEditionPlan(
    currentPlan,
    taskSpec,
    allowedPool,
    llmEnrichmentUsed,
    sourceRichnessByUid,
  );

  const maxRepairRounds = 2;
  let anyRepairApplied = false;
  let lastReviewNotes: string | undefined;

  for (let round = 0; round < maxRepairRounds; round += 1) {
    if (report.passed) break;
    if (!llmClient?.isConfigured() || !budget.canSpendTokens(2800)) break;

    const offendingUids = new Set([
      ...report.languageMismatchUids,
      ...report.thinArticleUids,
      ...report.missingFrogVoiceUids,
    ]);
    const offendingEntries = listAllPlanArticlesWithRoles(currentPlan).filter(({ article }) =>
      offendingUids.has(article.itemUid),
    );
    if (offendingEntries.length === 0 && report.topicAligned) break;

    try {
      const isEn = currentPlan.language === 'en';
      const targetArticles = offendingEntries.map(({ role, article: art }) => ({
        itemUid: art.itemUid,
        slotRole: role,
        minCharsTarget: minBodyLengthForRole(role, currentPlan.language),
        evidenceLevel: art.evidenceLevel,
        eyebrow: art.eyebrow,
        headline: art.title,
        deck: art.deck,
        paragraphs: art.paragraphs,
        frogTake: art.frogTake,
        verifiedSourceExcerpt: (candidateByUid.get(art.itemUid)?.rawText ?? '').slice(0, 2400),
      }));

      const issuesSummary = [
        report.languageMismatchUids.length > 0
          ? `Language mismatches: ${report.languageMismatchUids.join(', ')}`
          : null,
        report.thinArticleUids.length > 0
          ? `Too-brief articles needing substantive multi-paragraph expansion from verifiedSourceExcerpt: ${report.thinArticleUids.join(', ')}`
          : null,
        report.missingFrogVoiceUids.length > 0
          ? `Missing frogTake persona voice: ${report.missingFrogVoiceUids.join(', ')}`
          : null,
        !report.topicAligned
          ? `Issue title/editor note must reflect user topic "${taskSpec.topicSummary}"`
          : null,
      ].filter(Boolean);

      const reviewPrompt = isEn
        ? [
            `TARGETED EDITORIAL REPAIR PASS #${round + 1}: fix ONLY the flagged issues below.`,
            `Requested Topic: "${taskSpec.topicSummary}" | Target Language: ENGLISH | Frog Persona: "${persona.name}"`,
            `Findings: ${issuesSummary.join(' ; ')}`,
            `Rules:`,
            `1. Expand each flagged article using concrete facts, numbers, and context from verifiedSourceExcerpt to meet or exceed minCharsTarget (lead: 2-3 rich paragraphs; feature: 2-3 paragraphs; brief: 1-2 dense paragraphs). Keep metadata_only <= 155 chars.`,
            `2. Translate any remaining non-English passages into idiomatic English and ensure every article has a distinctive "${persona.name}" frogTake.`,
            `3. If topicAligned failed, update issueTitle/issueSubtitle/frogEditorNote to match "${taskSpec.topicSummary}".`,
            `Return strict JSON: { "approved": boolean, "reviewNotes": string, "issueTitle"?: string, "issueSubtitle"?: string, "frogEditorNote"?: string, "articlePatches": [{ "itemUid": string, "eyebrow"?: string, "headline"?: string, "deck"?: string, "paragraphs"?: string[], "pullQuote"?: string, "frogTake"?: string }] }`,
            `Items to Repair:\n${JSON.stringify({ issueTitle: currentPlan.title, issueSubtitle: currentPlan.subtitle, frogEditorNote: currentPlan.frogEditorNote, articles: targetArticles }, null, 2)}`,
          ].join('\n')
        : [
            `【定向去杂与扩写补修 · 第 ${round + 1} 轮】仅针对以下未达标项执行精准修补：`,
            `用户指定主题：「${taskSpec.topicSummary}」 | 目标语言：简体中文 | 青蛙性格：「${persona.name}」`,
            `质检问题：${issuesSummary.join('；')}`,
            `修补规范：`,
            `1. 针对字数偏少的稿件，严格依据 verifiedSourceExcerpt 补足具体细节、数据、背景与看点，达到或超过 minCharsTarget（lead 写足 2-3 段 380+ 字，feature 写足 2-3 段 260+ 字，brief 写足 110+ 字；metadata_only 严格单段 <= 150 字，不编造事实）。`,
            `2. 清理外文残留与抓取杂质，确保每条都有鲜活的「${persona.name}」青蛙短评 frogTake。`,
            `3. 若期名未对齐主题，同步修正 issueTitle / issueSubtitle / frogEditorNote。`,
            `只输出严格 JSON：{ "approved": boolean, "reviewNotes": string, "issueTitle"?: string, "issueSubtitle"?: string, "frogEditorNote"?: string, "articlePatches": [{ "itemUid": string, "eyebrow"?: string, "headline"?: string, "deck"?: string, "paragraphs"?: string[], "pullQuote"?: string, "frogTake"?: string }] }`,
            `待修补条目：\n${JSON.stringify({ issueTitle: currentPlan.title, issueSubtitle: currentPlan.subtitle, frogEditorNote: currentPlan.frogEditorNote, articles: targetArticles }, null, 2)}`,
          ].join('\n');

      const reviewRes = await llmClient.completeJson(
        {
          systemPrompt: buildFrogEditorialSystemPrompt(
            persona,
            personaManager,
            currentPlan.language,
          ),
          userPrompt: reviewPrompt,
          tier: 'strong',
          maxTokens: 4200,
          temperature: 0.35,
        },
        FinalReviewPatchSchema,
      );
      budget.recordTokens(reviewRes.tokensUsed);

      const patches = Array.isArray(reviewRes.data?.articlePatches)
        ? reviewRes.data.articlePatches
        : [];
      const patchMap = new Map(patches.map((p) => [p.itemUid, p]));
      const patchOne = (art: EditionArticle): EditionArticle => {
        const p = patchMap.get(art.itemUid);
        return p ? applyArticlePatch(art, p, currentPlan.language) : art;
      };

      const candidatePlan = EditionPlanSchema.parse({
        ...currentPlan,
        title: reviewRes.data.issueTitle?.trim() || currentPlan.title,
        subtitle: reviewRes.data.issueSubtitle?.trim() || currentPlan.subtitle,
        frogEditorNote: reviewRes.data.frogEditorNote?.trim() || currentPlan.frogEditorNote,
        leadArticle: patchOne(currentPlan.leadArticle),
        briefItems: currentPlan.briefItems.map(patchOne),
        featureArticles: currentPlan.featureArticles.map(patchOne),
        treasurePick: currentPlan.treasurePick ? patchOne(currentPlan.treasurePick) : undefined,
      });

      const postCheck = validateEditionPlanBindings(candidatePlan, allowedPool);
      if (postCheck.valid) {
        const prevIssueCount = offendingUids.size + (report.topicAligned ? 0 : 1);
        currentPlan = candidatePlan;
        anyRepairApplied = true;
        lastReviewNotes = reviewRes.data.reviewNotes;
        report = {
          ...auditEditionPlan(currentPlan, taskSpec, allowedPool, true, sourceRichnessByUid),
          llmReviewApplied: true,
          reviewNotes: lastReviewNotes,
        };
        const nextIssueCount =
          new Set([
            ...report.languageMismatchUids,
            ...report.thinArticleUids,
            ...report.missingFrogVoiceUids,
          ]).size + (report.topicAligned ? 0 : 1);
        // Stop immediately if converged, approved without remaining critical mismatches, or no progress made
        if (
          report.passed ||
          (reviewRes.data.approved && nextIssueCount >= prevIssueCount) ||
          nextIssueCount >= prevIssueCount
        ) {
          break;
        }
      } else {
        break;
      }
    } catch (error) {
      console.warn('[editorialPipeline] Targeted repair pass skipped on error:', error);
      break;
    }
  }

  return {
    plan: currentPlan,
    report: {
      ...report,
      llmReviewApplied: anyRepairApplied,
      reviewNotes: lastReviewNotes ?? report.reviewNotes,
    },
  };
}
