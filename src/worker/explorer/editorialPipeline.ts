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

/**
 * Stage 2: Dedicated API enrichment module.
 * Sends fetched search items to the configured LLM API to:
 *   1. Score & verify strict topic relevance against the user's requested topic;
 *   2. Deeply enrich every item's narrative into concrete, multi-paragraph prose in the user's target language;
 *   3. Weave authentic frog persona commentary (`frogTake` + `frogEditorNote`) into every entry.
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
  // Keep batches compact (3 articles/call) so responses finish fast without hitting output token caps
  const batchSize = 3;

  let issueTitle: string | undefined;
  let issueSubtitle: string | undefined;
  let frogEditorNote: string | undefined;
  let llmUsed = false;
  let lastErrorReason: string | undefined;

  try {
    const firstBatch = candidates.slice(0, batchSize);
    const firstPayload = firstBatch.map((it, idx) => ({
      itemUid: it.uid,
      slotRole: slotRoles[idx] ?? 'feature',
      platform: it.sourcePlatform,
      author: it.author ?? '',
      publishedAt: it.publishedAt ?? '',
      title: it.title,
      evidenceLevel: it.evidenceLevel,
      excerpt: (it.rawText ?? '').slice(0, 2400),
    }));

    const firstUserPrompt = isEn
      ? [
          `You are curating & enriching "${publicationLabel}" for the user's exact requested topic: "${taskSpec.topicSummary}".`,
          `Target Output Language: ENGLISH. Output strict JSON ONLY.`,
          `Editorial Enrichment & Style Requirements:`,
          `1. TOPIC RELEVANCE CHECK: For each item, set "isOnTopic" (boolean) and "relevanceScore" (0-100) measuring how closely it matches "${taskSpec.topicSummary}"${wildcard ? ' (user asked for open serendipitous discovery, so broad interesting picks are on-topic)' : ' (mark clearly unrelated articles as isOnTopic=false, relevanceScore<35)'}.`,
          `2. CONCRETE DEPTH (NO SHALLOW BLURBS):`,
          `   - slotRole="lead" (when evidenceLevel != "metadata_only"): write 2-3 substantive paragraphs (100-150 words each) unfolding background, concrete details/numbers/mechanics from the excerpt, and why it matters; plus a crisp "deck", an editorial "pullQuote", and a charming "frogTake".`,
          `   - slotRole="feature" (when evidenceLevel != "metadata_only"): write 2-3 detailed paragraphs (85-135 words each) explaining specifics, nuance, and reader value; plus "deck" and a distinct "frogTake".`,
          `   - slotRole="brief" or "treasure": write 1-2 information-dense paragraphs (65-105 words) with concrete specifics + a snappy "frogTake".`,
          `   - CRITICAL anti-hallucination rule: if evidenceLevel == "metadata_only", paragraphs MUST stay 1 concise cue under 155 characters with zero invented details, plus a short honest "frogTake".`,
          `3. FROG VOICE & LANGUAGE FLAVOR: Every single article MUST include a lively, persona-authentic "frogTake" (1-2 sentences) in natural English matching "${persona.name}", and write a bespoke 80-120 word "frogEditorNote" referencing this exact topic and stories.`,
          `4. ISSUE TITLE ALIGNMENT: "issueTitle" and "issueSubtitle" MUST directly reflect "${taskSpec.topicSummary}". Keep "issueTitle" concise (<= 24 words).`,
          `JSON Schema: { "issueTitle": string, "issueSubtitle": string, "frogEditorNote": string, "articles": [{ "itemUid": string, "isOnTopic": boolean, "relevanceScore": number, "eyebrow": string, "headline": string, "deck"?: string, "paragraphs": string[], "pullQuote"?: string, "frogTake": string }] }`,
          `Verified Candidate Pool:\n${JSON.stringify(firstPayload, null, 2)}`,
        ].join('\n')
      : [
          `请为本期「${publicationLabel}」执行【深度内容丰富 + 主题相关性核验 + 青蛙语言风格润色】，用户指定的搜索主题为：「${taskSpec.topicSummary}」。`,
          `目标语言：简体中文（所有标题、导语、正文、引语、青蛙短评与卷首语必须为流畅地道的中文，外文素材须自然编译并保留关键专有名词）。只输出严格 JSON。`,
          `深度丰富与风格要求：`,
          `1. 主题强对齐核验：为每条素材评估 isOnTopic（boolean）与 relevanceScore（0-100）${wildcard ? '（本次为随缘寻宝，高质量有趣条目均视为切题）' : `；若与「${taskSpec.topicSummary}」明显无关，请如实标为 isOnTopic=false 且 relevanceScore<35`}。`,
          `2. 拒绝敷衍简写，务必写出具体细节：`,
          `   - slotRole="lead"（非 metadata_only）：写 2-3 段丰满深入的报刊正文（每段 140-220 字），完整交代背景、素材里的具体案例/数据/技术或创作亮点、以及值得关注的理由；必须提供导语 deck、高亮引语 pullQuote 和青蛙短评 frogTake。`,
          `   - slotRole="feature"（非 metadata_only）：写 2-3 段内容扎实的报道或评论（每段 120-190 字），把核心信息、关键细节与看点讲透；必须提供 deck 与青蛙短评 frogTake。`,
          `   - slotRole="brief" 或 "treasure"：写 1-2 段高密度具体解读（100-150 字，讲清做了什么、具体亮点在哪、适合谁），并附带一条鲜活的青蛙短评 frogTake。`,
          `   - 反幻觉红线：若某条目 evidenceLevel 为 "metadata_only"，paragraphs 严格限制为 1 段不超过 150 字的克制线索说明，绝不编造原文未给出的细节，但仍可附上贴合性格的诚实 frogTake。`,
          `3. 青蛙特色语言风格：每一条稿件都要有独具「${persona.name}」口吻的 frogTake（1-2 句，鲜活具体，禁止千篇一律），并在 frogEditorNote 中写 100-160 字紧扣「${taskSpec.topicSummary}」与本期真实内容的卷首青蛙手记。`,
          `4. 期名紧扣主题：issueTitle（建议 8-22 字，凝练有刊物感）与 issueSubtitle（<= 80 字）必须明确对应「${taskSpec.topicSummary}」。`,
          `JSON 结构：{ "issueTitle": string, "issueSubtitle": string, "frogEditorNote": string, "articles": [{ "itemUid": string, "isOnTopic": boolean, "relevanceScore": number, "eyebrow": string, "headline": string, "deck"?: string, "paragraphs": string[], "pullQuote"?: string, "frogTake": string }] }`,
          `已核验候选素材池：\n${JSON.stringify(firstPayload, null, 2)}`,
        ].join('\n');

    const firstRes = await llmClient.completeJson(
      {
        systemPrompt,
        userPrompt: firstUserPrompt,
        tier: 'strong',
        maxTokens: 5600,
      },
      LenientBatchEnvelopeSchema,
    );
    budget.recordTokens(firstRes.tokensUsed);

    const safeTitle = trimOptionalString(firstRes.data.issueTitle, 120);
    const safeSub = trimOptionalString(firstRes.data.issueSubtitle, 300);
    const safeNote = trimOptionalString(firstRes.data.frogEditorNote, 460);
    if (safeTitle && safeTitle.length >= 2) issueTitle = safeTitle;
    if (safeSub && safeSub.length >= 4) issueSubtitle = safeSub;
    if (safeNote && safeNote.length >= 15) frogEditorNote = safeNote;

    for (const rawArt of firstRes.data.articles) {
      const parsedArt = parseEnrichedArticleResilient(rawArt);
      if (parsedArt) {
        enrichedByUid.set(parsedArt.itemUid, parsedArt);
        llmUsed = true;
      }
    }
    if (!llmUsed) {
      lastErrorReason = '首轮润色返回空稿件列表';
    }
  } catch (error) {
    lastErrorReason = error instanceof Error ? error.message : String(error);
    console.warn('[editorialPipeline] First LLM enrichment batch failed:', error);
  }

  // Subsequent batches run independently so one failed batch never wipes out the rest
  for (let offset = batchSize; offset < candidates.length; offset += batchSize) {
    if (!budget.canSpendTokens(3500)) break;
    const slice = candidates.slice(offset, offset + batchSize);
    const batchPayload = slice.map((it, localIdx) => ({
      itemUid: it.uid,
      slotRole: slotRoles[offset + localIdx] ?? 'feature',
      platform: it.sourcePlatform,
      author: it.author ?? '',
      publishedAt: it.publishedAt ?? '',
      title: it.title,
      evidenceLevel: it.evidenceLevel,
      excerpt: (it.rawText ?? '').slice(0, 2000),
    }));

    const batchPrompt = isEn
      ? [
          `Continue enriching the next ${slice.length} articles for "${publicationLabel}" on topic "${taskSpec.topicSummary}" in idiomatic editorial ENGLISH.`,
          `Score isOnTopic & relevanceScore (0-100), write 2 rich concrete paragraphs per feature (1 concise cue <= 155 chars if metadata_only), and give EVERY article a distinct "${persona.name}" frogTake.`,
          `Output strict JSON: { "articles": [{ "itemUid", "isOnTopic", "relevanceScore", "eyebrow", "headline", "deck"?, "paragraphs", "frogTake" }] }`,
          `Items:\n${JSON.stringify(batchPayload, null, 2)}`,
        ].join('\n')
      : [
          `继续为主题「${taskSpec.topicSummary}」的「${publicationLabel}」深度撰写后续 ${slice.length} 条简体中文内容，只输出严格 JSON：{ "articles": [{ "itemUid", "isOnTopic", "relevanceScore", "eyebrow", "headline", "deck"?, "paragraphs", "frogTake" }] }。`,
          `请评估 isOnTopic 与 relevanceScore（0-100），每篇非 metadata_only 写出 2 段具体饱满的细节叙述（metadata_only 严格 1 段 <= 150 字），并为每条附上「${persona.name}」口吻的青蛙短评 frogTake。`,
          `候选素材：\n${JSON.stringify(batchPayload, null, 2)}`,
        ].join('\n');

    try {
      const batchRes = await llmClient.completeJson(
        {
          systemPrompt,
          userPrompt: batchPrompt,
          tier: 'strong',
          maxTokens: 4800,
        },
        LenientBatchEnvelopeSchema,
      );
      budget.recordTokens(batchRes.tokensUsed);
      for (const rawArt of batchRes.data.articles) {
        const parsedArt = parseEnrichedArticleResilient(rawArt);
        if (parsedArt) {
          enrichedByUid.set(parsedArt.itemUid, parsedArt);
          llmUsed = true;
        }
      }
    } catch (error) {
      lastErrorReason = error instanceof Error ? error.message : String(error);
      console.warn(`[editorialPipeline] Batch offset=${offset} failed:`, error);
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

function listAllPlanArticles(plan: EditionPlan): EditionArticle[] {
  return [
    plan.leadArticle,
    ...plan.briefItems,
    ...plan.featureArticles,
    ...(plan.treasurePick ? [plan.treasurePick] : []),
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

/**
 * Programmatic pre-template editorial audit verifying bindings, target language consistency,
 * content richness, frog persona commentary, and topic alignment.
 */
export function auditEditionPlan(
  plan: EditionPlan,
  taskSpec: ExploreTaskCreate,
  allowedPool: readonly AllowedSourceReference[],
  expectFrogVoice: boolean,
): EditionAuditReport {
  const binding = validateEditionPlanBindings(plan, allowedPool);
  const articles = listAllPlanArticles(plan);
  const languageMismatchUids: string[] = [];
  const thinArticleUids: string[] = [];
  const missingFrogVoiceUids: string[] = [];

  for (const art of articles) {
    if (hasLanguageMismatch(art, plan.language)) {
      languageMismatchUids.push(art.itemUid);
    }
    const bodyLen = art.paragraphs.reduce((acc, p) => acc + p.trim().length, 0);
    const minRichLen = plan.language === 'en' ? 120 : 75;
    if (art.evidenceLevel !== 'metadata_only' && bodyLen < minRichLen) {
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
 * Stage 3: Final Pre-Template Quality & Style Review Pass.
 * Inspects the drafted EditionPlan for topic alignment, language compliance, narrative specificity,
 * and frog persona style — invoking an LLM copy-edit review pass when configured — and strictly
 * re-validates schema & source bindings before handing the finalized plan to the TSX template renderer.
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

  let currentPlan = draftPlan;
  let report = auditEditionPlan(currentPlan, taskSpec, allowedPool, llmEnrichmentUsed);

  if (llmClient?.isConfigured() && budget.canSpendTokens(2800)) {
    try {
      const isEn = currentPlan.language === 'en';
      const draftArticles = listAllPlanArticles(currentPlan).map((art) => ({
        itemUid: art.itemUid,
        evidenceLevel: art.evidenceLevel,
        eyebrow: art.eyebrow,
        headline: art.title,
        deck: art.deck,
        paragraphs: art.paragraphs,
        frogTake: art.frogTake,
        verifiedSourceExcerpt: (candidateByUid.get(art.itemUid)?.rawText ?? '').slice(0, 900),
      }));

      const issuesSummary = [
        report.languageMismatchUids.length > 0
          ? `Language mismatches on itemUids: ${report.languageMismatchUids.join(', ')}`
          : null,
        report.thinArticleUids.length > 0
          ? `Too-brief descriptions needing richer concrete details from verifiedSourceExcerpt on itemUids: ${report.thinArticleUids.join(', ')}`
          : null,
        report.missingFrogVoiceUids.length > 0
          ? `Missing frogTake persona voice on itemUids: ${report.missingFrogVoiceUids.join(', ')}`
          : null,
        !report.topicAligned
          ? `Issue title/editor note should explicitly reflect user topic "${taskSpec.topicSummary}"`
          : null,
      ].filter(Boolean);

      const reviewPrompt = isEn
        ? [
            `Perform a FINAL PRE-PRINT QUALITY & STYLE CHECK before binding this issue to the layout template.`,
            `Requested Topic: "${taskSpec.topicSummary}" | Target Language: ENGLISH | Frog Persona: "${persona.name}"`,
            `Automated Pre-Check Findings: ${issuesSummary.length > 0 ? issuesSummary.join(' ; ') : 'No structural errors — polish language cadence, specificity, and frog persona warmth where helpful.'}`,
            `Checklist:`,
            `1. Confirm issueTitle, issueSubtitle, and frogEditorNote match "${taskSpec.topicSummary}" in natural English.`,
            `2. Fix any remaining non-English text or shallow summaries using ONLY verifiedSourceExcerpt (keep metadata_only <= 155 chars).`,
            `3. Ensure every article has a lively, character-authentic frogTake matching "${persona.name}".`,
            `Return strict JSON: { "approved": boolean, "reviewNotes": string, "issueTitle"?: string, "issueSubtitle"?: string, "frogEditorNote"?: string, "articlePatches": [{ "itemUid": string, "eyebrow"?: string, "headline"?: string, "deck"?: string, "paragraphs"?: string[], "pullQuote"?: string, "frogTake"?: string }] }`,
            `Draft Edition:\n${JSON.stringify({ issueTitle: currentPlan.title, issueSubtitle: currentPlan.subtitle, frogEditorNote: currentPlan.frogEditorNote, articles: draftArticles }, null, 2)}`,
          ].join('\n')
        : [
            `请在对刊物进行最终模板排版输出前，执行【终审校对与风格精修】。`,
            `用户指定主题：「${taskSpec.topicSummary}」 | 目标语言：简体中文 | 青蛙性格：「${persona.name}」`,
            `程序初检提示：${issuesSummary.length > 0 ? issuesSummary.join('；') : '结构校验通过，请重点核查每条内容是否足够具体耐读、语言是否地道流畅、青蛙特色口吻是否生动贴切。'}`,
            `终审清单：`,
            `1. 核对 issueTitle、issueSubtitle、frogEditorNote 是否紧扣「${taskSpec.topicSummary}」且为地道中文。`,
            `2. 若有未翻译的外文段落、或描述过短空洞的条目，请严格基于 verifiedSourceExcerpt 补足具体细节（metadata_only 保持单段 <= 150 字，不编造事实）。`,
            `3. 检查并润色每条稿件的 frogTake 与卷首手记，确保体现「${persona.name}」鲜明的青蛙编辑口吻。`,
            `只输出严格 JSON：{ "approved": boolean, "reviewNotes": string, "issueTitle"?: string, "issueSubtitle"?: string, "frogEditorNote"?: string, "articlePatches": [{ "itemUid": string, "eyebrow"?: string, "headline"?: string, "deck"?: string, "paragraphs"?: string[], "pullQuote"?: string, "frogTake"?: string }] }`,
            `待终审草稿：\n${JSON.stringify({ issueTitle: currentPlan.title, issueSubtitle: currentPlan.subtitle, frogEditorNote: currentPlan.frogEditorNote, articles: draftArticles }, null, 2)}`,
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
          maxTokens: 3800,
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
        currentPlan = candidatePlan;
        report = {
          ...auditEditionPlan(currentPlan, taskSpec, allowedPool, true),
          llmReviewApplied: true,
          reviewNotes: reviewRes.data.reviewNotes,
        };
      }
    } catch (error) {
      console.warn('[editorialPipeline] Final review pass skipped on error:', error);
    }
  }

  return { plan: currentPlan, report };
}
