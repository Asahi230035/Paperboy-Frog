import {
  EditionPlanSchema,
  isMostlyEnglish,
  validateEditionPlanBindings,
  type AllowedSourceReference,
  type EditionArticle,
  type EditionPlan,
  type MediaAsset,
  type SpotIllustrationKind,
} from '@shared/edition';
import type { EditorialLanguage, ExploreTaskCreate, MemoryItem } from '@shared/types';
import { computeContentRichnessUnits, isMojibakeText } from '../connectors/webExtractor';
import type { UnifiedLlmClient } from '../llm/client';
import type { PersonaConfig, PersonaManager } from '../persona/loader';
import type { ExploreBudgetLimiter } from './budget';
import type { DeduplicatedItem } from './dedup';
import {
  enrichCandidatesWithLlm,
  isWildcardTopics,
  reviewEditionBeforeTemplate,
  type EditionAuditReport,
  type EditorialSlotRole,
  type EnrichedArticleItem,
} from './editorialPipeline';

export interface ScoredContentItem extends DeduplicatedItem {
  qualityScore: number;
}

/**
 * Deterministic relevance, evidence quality, freshness, and long-term preference scorer.
 */
export function scoreContentItems(
  items: readonly DeduplicatedItem[],
  topics: readonly string[],
  memories: readonly MemoryItem[],
): ScoredContentItem[] {
  const topicTokens = topics
    .flatMap((t) => t.toLowerCase().split(/[\s,，、×/+]+/))
    .filter((t) => t.length >= 2);

  const positiveTokens = memories
    .filter(
      (m) =>
        m.category === 'long_term' ||
        m.category === 'goal' ||
        m.category === 'tracking' ||
        m.category === 'aesthetic',
    )
    .flatMap((m) =>
      m.content
        .replace(/^(偏爱|关注领域)[:：]/, '')
        .toLowerCase()
        .split(/[\s/·,，、]+/),
    )
    .filter((t) => t.length >= 2);

  const negativeTokens = memories
    .filter((m) => m.category === 'negative')
    .flatMap((m) =>
      m.content
        .replace(/^少推[:：]/, '')
        .toLowerCase()
        .split(/[\s/·,，、]+/),
    )
    .filter((t) => t.length >= 2);

  return items
    .map((item) => {
      let score = 40;
      const haystack =
        `${item.title} ${item.rawText ?? ''} ${item.tags.join(' ')} ${item.sourcePlatform}`.toLowerCase();

      // Evidence depth bonus
      if (item.evidenceLevel === 'full_content') score += 24;
      else if (item.evidenceLevel === 'snippet') score += 12;

      // Multi-source cross-validation bonus
      score += Math.min(15, item.secondarySources.length * 8);

      // Visual richness bonus
      if (item.mediaUrls.length > 0) score += 6;

      // Topic match
      for (const tok of topicTokens) {
        if (haystack.includes(tok)) score += 9;
      }

      // Memory preference alignment
      for (const tok of positiveTokens) {
        if (haystack.includes(tok)) score += 6;
      }
      for (const tok of negativeTokens) {
        if (haystack.includes(tok)) score -= 22;
      }

      return {
        ...item,
        qualityScore: Math.max(0, Math.min(100, Math.round(score))),
      };
    })
    .sort((a, b) => b.qualityScore - a.qualityScore);
}

function inferSpotKind(topics: readonly string[]): SpotIllustrationKind {
  const joined = topics.join(' ').toLowerCase();
  if (/(游戏|steam|像素|game)/.test(joined)) return 'game';
  if (/(设计|创意|美术|design)/.test(joined)) return 'creative';
  if (/(科技|开源|github|ai|代码|论文)/.test(joined)) return 'tech';
  if (/(随缘|寻宝)/.test(joined)) return 'treasure';
  return 'book';
}

function formatWindowLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Strips common web-scraper & forum boilerplate (timestamps, "评论/导语" tags, emoji clusters)
 * so even offline/fallback text reads cleanly on paper without raw HTML/forum clutter.
 */
export function sanitizeScrapedFallbackText(raw: string): string {
  if (isMojibakeText(raw)) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\uFFFD+/g, '')
    .replace(/^\[编辑视角\][^\n]*\n*/gm, '')
    .replace(/^【补充来源\s*·\s*[^】]+】/gm, '')
    .replace(
      /(?:^|\s)[^\s]{2,12}\s+\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?\s*(?:评论|导语|阅读|浏览|来源)?[:：]?\s*/g,
      ' ',
    )
    .replace(/^(?:导语|摘要|原标题|来源)[:：]\s*/gm, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]{1,}/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Compacts long conversational commission briefs (e.g. 50-char multi-clause user prompts)
 * into a crisp masthead/filename title without cutting mid-phrase.
 */
export function formatConciseTopicLabel(summary: string, maxLen = 28): string {
  const trimmed = summary.trim();
  if (!trimmed) return '今日精选';
  const primary = trimmed.split(/[：:。！？\n]/)[0]?.trim() || trimmed;
  const stripped = primary
    .replace(/^(?:围绕|关于)/, '')
    .replace(/(?:的一期主题读物|的主题读物|主题读物|一期特刊)$/, '')
    .trim();
  const candidate = stripped.length >= 2 ? stripped : primary;
  if (candidate.length <= maxLen) return candidate;
  return `${candidate.slice(0, maxLen).trim()}…`;
}

/**
 * Splits verified extracted text into 2-3 coherent, readable editorial paragraphs
 * without mid-sentence truncation so even deterministic offline curation reads richly.
 */
function splitIntoRichParagraphs(
  rawText: string,
  maxParagraphs: number,
  targetCharsPerPara: number,
): string[] {
  const normalized = sanitizeScrapedFallbackText(rawText);
  if (!normalized) return [];

  // Prefer natural paragraph breaks first
  const naturalParas = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 24);

  if (naturalParas.length >= 2) {
    return naturalParas
      .slice(0, maxParagraphs)
      .map((p) => trimAtSentenceBoundary(p, targetCharsPerPara + 120));
  }

  // Otherwise segment cleanly along CJK/Latin sentence endings
  const flat = normalized.replace(/\s+/g, ' ');
  const sentences = flat
    .split(/(?<=[。！？.!?])\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) {
    return [trimAtSentenceBoundary(flat, targetCharsPerPara + 160)];
  }

  const out: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    if (out.length >= maxParagraphs) break;
    if (current.length > 0 && current.length + sentence.length > targetCharsPerPara) {
      out.push(current.trim());
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current.trim() && out.length < maxParagraphs) {
    out.push(current.trim());
  }

  return out.length > 0 ? out : [trimAtSentenceBoundary(flat, targetCharsPerPara + 120)];
}

function trimAtSentenceBoundary(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  const slice = text.slice(0, maxLen);
  const lastStop = Math.max(
    slice.lastIndexOf('。'),
    slice.lastIndexOf('！'),
    slice.lastIndexOf('？'),
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? '),
  );
  if (lastStop > maxLen * 0.55) {
    return slice.slice(0, lastStop + 1).trim();
  }
  return `${slice.trim()}…`;
}

function buildArticleFromItem(
  item: ScoredContentItem,
  role: EditorialSlotRole,
  language: EditorialLanguage,
  persona: PersonaConfig,
  override?: EnrichedArticleItem,
  spotKind?: SpotIllustrationKind,
  verifiedMedia?: readonly MediaAsset[],
): EditionArticle {
  const isMetadataOnly = item.evidenceLevel === 'metadata_only';
  const isEn = language === 'en';

  // Enforce anti-hallucination rule: metadata_only MUST stay a single concise cue <= 160 chars
  let paragraphs: string[];
  if (isMetadataOnly) {
    const rawCue =
      override?.paragraphs[0] ??
      item.rawText ??
      (isEn
        ? `Verified lead from ${item.sourcePlatform}. Open the source link below for full details.`
        : `来自 ${item.sourcePlatform} 的精选线索，可点击原文链接进一步查看完整详情。`);
    paragraphs = [rawCue.slice(0, 160)];
  } else if (override && override.paragraphs.length > 0) {
    paragraphs = override.paragraphs;
  } else {
    const text = (item.rawText ?? '').trim();
    if (text.length > 0) {
      const maxParas = role === 'lead' ? 3 : role === 'feature' ? 2 : 1;
      const targetChars = role === 'lead' ? 220 : role === 'feature' ? 190 : 170;
      paragraphs = splitIntoRichParagraphs(text, maxParas, targetChars);
    } else {
      paragraphs = [
        isEn
          ? `Curated highlight from ${item.sourcePlatform} covering "${item.title}". Click the source link to explore the full discussion.`
          : `来自 ${item.sourcePlatform} 的公开精选条目《${item.title}》，点击下方来源链接即可直达原帖阅读完整内容。`,
      ];
    }
  }

  const sources = [
    {
      platform: item.sourcePlatform,
      url: item.canonicalUrl,
      author: item.author,
      publishedAt: item.publishedAt?.slice(0, 10),
      label: isEn ? 'Read Source' : '阅读原文',
    },
    ...item.secondarySources.slice(0, 2).map((sec) => ({
      platform: sec.platform,
      url: sec.url,
    })),
  ];

  const title = override?.headline ?? item.title;
  // Never duplicate paragraphs[0] verbatim into a fallback deck; only show deck when LLM wrote a distinct one.
  const deck = override?.deck;

  // Never paste generic fallback frogTake onto short stubs or non-lead offline cards;
  // only attach a restrained persona lead note when genuine full_content is present.
  const fallbackFrogTake =
    role === 'lead' &&
    item.evidenceLevel === 'full_content' &&
    (item.rawText?.trim().length ?? 0) >= 60
      ? buildFallbackFrogTake(item, persona, isEn)
      : undefined;

  const media: MediaAsset[] =
    verifiedMedia !== undefined
      ? [...verifiedMedia]
      : item.mediaUrls.slice(0, 1).map((url) => ({
          url,
          caption: isEn
            ? `Source visual via ${item.sourcePlatform}`
            : `${item.sourcePlatform} 原文配图`,
        }));

  return {
    itemUid: item.uid,
    eyebrow: override?.eyebrow ?? item.sourcePlatform,
    title: title.slice(0, 155),
    deck,
    paragraphs,
    pullQuote: override?.pullQuote,
    frogTake: override?.frogTake ?? fallbackFrogTake,
    tags: item.tags.slice(0, 4),
    evidenceLevel: item.evidenceLevel,
    sources,
    media,
    spotKind,
    isEnglishTitle: isEn || isMostlyEnglish(title),
  };
}

function buildFallbackFrogTake(
  item: ScoredContentItem,
  persona: PersonaConfig,
  isEn: boolean,
): string {
  const multi = item.secondarySources.length > 0;
  if (isEn) {
    if (persona.id === 'snarky_editor') {
      return `Pulled from ${item.sourcePlatform}${multi ? ' across multiple threads' : ''} — rare signal without the usual hype.`;
    }
    if (persona.id === 'retro_paperboy') {
      return `Filed from ${item.sourcePlatform}${multi ? ' with cross-checked notes' : ''} — quiet details best read slowly.`;
    }
    return `Ribbit — picked from ${item.sourcePlatform}${multi ? ' and related threads' : ''} for today's calm desk reading.`;
  }
  if (persona.id === 'snarky_editor') {
    return `来自 ${item.sourcePlatform}${multi ? ' 的多源交叉核验' : ''}，少见的实在信息，留作本期头题。`;
  }
  if (persona.id === 'retro_paperboy') {
    return `自 ${item.sourcePlatform}${multi ? ' 等多处采风核验' : ''} 摘录入版，字句扎实，适合静读片刻。`;
  }
  return `呱，自 ${item.sourcePlatform}${multi ? ' 等公开来源' : ''} 挑回的头题选读，附原帖出处可顺藤深看。`;
}

function buildDefaultEditorNote(
  topicSummary: string,
  count: number,
  persona: PersonaConfig,
  isEn: boolean,
): string {
  if (isEn) {
    if (persona.id === 'snarky_editor') {
      return `Filtered out the usual noise around "${topicSummary}" and kept ${count} verifiable ${count === 1 ? 'piece' : 'pieces'} for this run. Tap any corner stamp to steer my red pen next issue.`;
    }
    if (persona.id === 'retro_paperboy') {
      return `Fresh off the press: ${count} verified ${count === 1 ? 'dispatch' : 'dispatches'} gathered along "${topicSummary}". The ink has just dried—read at your own pace, and tap a corner stamp to mark what stays on your desk.`;
    }
    return `Ribbit — gathered ${count} verified ${count === 1 ? 'piece' : 'pieces'} around "${topicSummary}" from the open web. Take your time with a cup of tea, and tap any corner stamp if you want more along this thread next time.`;
  }
  if (persona.id === 'snarky_editor') {
    return `围绕「${topicSummary}」把常见水文先替你挡在门外，这期只留下 ${count} 篇出处清晰、能翻出实在信息的条目。看完点一下右下角小印章，下期按你的口味继续收窄。`;
  }
  if (persona.id === 'retro_paperboy') {
    return `本期沿着「${topicSummary}」采风，共核验收录 ${count} 篇来路明晰的文字。油墨初干，愿这一叠纸页陪你度过从容的片刻；若遇合心意的篇目，轻点角落印章即可留记于选稿簿。`;
  }
  return `呱，这趟沿着「${taskSummarySafe(topicSummary)}」逛了一圈公开水域，带回 ${count} 篇核验过原文出处的精选条目。泡杯热茶慢慢翻吧，碰到喜欢的篇目点一下角落像素印章，桌角的我会记进选稿簿。`;
}

function taskSummarySafe(summary: string): string {
  return summary.trim() || '今日精选';
}

export interface CurateEditionInput {
  editionId: string;
  issueNo: number;
  taskSpec: ExploreTaskCreate;
  language?: EditorialLanguage;
  candidates: readonly ScoredContentItem[];
  persona: PersonaConfig;
  personaManager: PersonaManager;
  llmClient: UnifiedLlmClient | null;
  budget: ExploreBudgetLimiter;
  verifiedMediaByUid?: ReadonlyMap<string, MediaAsset[]>;
  onLlmFallback?: (reason: string) => void;
  onReviewStage?: (report?: EditionAuditReport) => void;
}

function isAnimeZineVibe(
  topics: readonly string[],
  candidates: readonly ScoredContentItem[],
): boolean {
  const joinedTopics = topics.join(' ').toLowerCase();
  if (/(动漫|番剧|新番|二次元|漫画|bangumi|anime|manga|acg)/i.test(joinedTopics)) {
    return true;
  }
  const acgHits = candidates.filter((item) => {
    const text = `${item.sourcePlatform} ${item.tags.join(' ')} ${item.title}`.toLowerCase();
    return /(bangumi|anime|manga|番剧|动漫|二次元)/i.test(text);
  }).length;
  return acgHits >= Math.max(2, Math.ceil(candidates.length / 2));
}

function isZineVisualVibe(
  topics: readonly string[],
  candidates: readonly ScoredContentItem[],
): boolean {
  const joinedTopics = topics.join(' ').toLowerCase();
  if (
    /(设计|创意|美术|独立游戏|像素|摄影|插画|手账|生活|文化|design|creative|indie)/i.test(
      joinedTopics,
    )
  ) {
    return true;
  }
  const mediaRichCount = candidates.filter((item) => item.mediaUrls.length > 0).length;
  const evergreenCount = candidates.filter((item) => item.isEvergreen).length;
  return (
    mediaRichCount >= Math.max(2, Math.ceil(candidates.length / 2)) ||
    evergreenCount >= Math.ceil(candidates.length * 0.6)
  );
}

export function resolveCuratedFormat(
  taskSpec: ExploreTaskCreate,
  selected: readonly ScoredContentItem[],
): {
  issueType: 'newspaper' | 'magazine';
  themeId: 'classic_newspaper' | 'frog_zine' | 'anime_zine';
} {
  if (taskSpec.preferredThemeId === 'anime_zine') {
    return { issueType: 'magazine', themeId: 'anime_zine' };
  }
  if (taskSpec.preferredThemeId === 'frog_zine') {
    return { issueType: 'magazine', themeId: 'frog_zine' };
  }
  if (taskSpec.preferredThemeId === 'classic_newspaper') {
    return { issueType: 'newspaper', themeId: 'classic_newspaper' };
  }

  if (taskSpec.issueType === 'newspaper') {
    return { issueType: 'newspaper', themeId: 'classic_newspaper' };
  }
  if (taskSpec.issueType === 'magazine') {
    return {
      issueType: 'magazine',
      themeId: isAnimeZineVibe(taskSpec.topics, selected) ? 'anime_zine' : 'frog_zine',
    };
  }

  // issueType === 'auto': intelligently pick based on topic vibe, visual richness & timeliness
  if (isAnimeZineVibe(taskSpec.topics, selected)) {
    return { issueType: 'magazine', themeId: 'anime_zine' };
  }
  const fastNewsSignals = selected.filter((item) => {
    const src = item.sourcePlatform.toLowerCase();
    return src === 'hn' || src === 'arxiv' || src.startsWith('r/') || !item.isEvergreen;
  }).length;
  const joinedTopics = taskSpec.topics.join(' ').toLowerCase();
  if (
    /(快讯|新闻|热点|晨报|早报|news|digest|brief)/i.test(joinedTopics) ||
    (fastNewsSignals >= Math.ceil(selected.length * 0.6) && !isZineVisualVibe(taskSpec.topics, []))
  ) {
    return { issueType: 'newspaper', themeId: 'classic_newspaper' };
  }
  if (isZineVisualVibe(taskSpec.topics, selected)) {
    return { issueType: 'magazine', themeId: 'frog_zine' };
  }
  return { issueType: 'newspaper', themeId: 'classic_newspaper' };
}

function isSubstantiveSource(item: ScoredContentItem): boolean {
  return (
    item.evidenceLevel === 'full_content' ||
    (item.evidenceLevel === 'snippet' && computeContentRichnessUnits(item.rawText ?? '') >= 360)
  );
}

/**
 * Tiering rule: promotes substantive full_content candidates into lead/feature roles while
 * cleanly demoting thin metadata_only stubs to brief roles so hollow cards never dilute the issue.
 */
function assignSlotRolesForCandidates(
  items: readonly ScoredContentItem[],
  issueType: 'newspaper' | 'magazine',
): EditorialSlotRole[] {
  const count = items.length;
  if (count <= 1) return ['lead'];

  const hasAnyRich = items.some((it) => isSubstantiveSource(it));
  const roles: EditorialSlotRole[] = new Array<EditorialSlotRole>(count).fill('feature');
  roles[0] = 'lead';

  if (issueType === 'newspaper') {
    const targetBriefs = count <= 3 ? 1 : Math.min(3, Math.max(1, count - 2));
    let briefAssigned = 0;

    // Assign thin metadata_only items as briefs first
    for (let i = 1; i < count; i += 1) {
      if (items[i]!.evidenceLevel === 'metadata_only') {
        roles[i] = 'brief';
        briefAssigned += 1;
      }
    }
    // Top up remaining brief slots from the earliest non-lead entries if needed
    for (let i = 1; i < count && briefAssigned < targetBriefs; i += 1) {
      if (roles[i] !== 'brief') {
        roles[i] = 'brief';
        briefAssigned += 1;
      }
    }
    // Last feature slot becomes treasure when issue has >= 5 stories
    if (count >= 5) {
      for (let i = count - 1; i >= 1; i -= 1) {
        if (roles[i] === 'feature') {
          roles[i] = 'treasure';
          break;
        }
      }
    }
    return roles;
  }

  // Magazine: keep substantive items as feature; demote metadata_only stubs to brief (compact index)
  if (hasAnyRich) {
    for (let i = 1; i < count; i += 1) {
      if (items[i]!.evidenceLevel === 'metadata_only') {
        roles[i] = 'brief';
      }
    }
  }
  return roles;
}

function prioritizeSubstantiveLead(items: readonly ScoredContentItem[]): ScoredContentItem[] {
  if (items.length <= 1) return [...items];
  const rich = items.filter((it) => isSubstantiveSource(it));
  const medium = items.filter((it) => !isSubstantiveSource(it) && it.evidenceLevel !== 'metadata_only');
  const thin = items.filter((it) => it.evidenceLevel === 'metadata_only');
  return [...rich, ...medium, ...thin];
}

/**
 * AI Editor-in-Chief orchestrating the dedicated Editorial Enrichment & Final Review Pipeline:
 *   1. Respects the exact user-specified item count (1..20, zero forced 3-item minimum);
 *   2. Calls the LLM Enrichment module to score topic alignment, deepen each item's narrative in the
 *      user's target language, and infuse authentic frog persona voice (`frogTake` & `frogEditorNote`);
 *   3. Runs the Pre-Template Final Review Pass before handing the verified EditionPlan to TSX templates.
 */
export async function curateEditionPlan(input: CurateEditionInput): Promise<EditionPlan> {
  const { editionId, issueNo, taskSpec, candidates, persona, personaManager, llmClient, budget } =
    input;

  if (candidates.length === 0) {
    throw new Error('Cannot curate an edition with zero verified content items');
  }

  const language: EditorialLanguage = input.language ?? taskSpec.language ?? 'zh';
  const isEn = language === 'en';
  const targetCount = Math.max(1, Math.min(20, taskSpec.maxItems ?? 7));
  const wildcard = isWildcardTopics(taskSpec.topics);

  // Prioritize substantive full-text sources before metadata_only stubs
  const orderedCandidates = prioritizeSubstantiveLead(candidates);

  // Give the LLM enrichment pass a slightly wider pool when available so off-topic items can be dropped
  const candidateSlice = orderedCandidates.slice(
    0,
    llmClient?.isConfigured()
      ? Math.min(orderedCandidates.length, Math.max(targetCount + 3, targetCount))
      : targetCount,
  );
  const { issueType: resolvedIssueType, themeId } = resolveCuratedFormat(
    taskSpec,
    candidateSlice.slice(0, targetCount),
  );
  const initialRoles = assignSlotRolesForCandidates(candidateSlice, resolvedIssueType);
  const spotKind = inferSpotKind(taskSpec.topics);

  const publicationLabel =
    themeId === 'anime_zine'
      ? isEn
        ? 'FROG! Manga & Anime Zine'
        : 'FROG! 蛙刊（连环蛙刊）'
      : themeId === 'frog_zine'
        ? isEn
          ? 'FROG ZINE Curated Magazine'
          : 'FROG ZINE 青蛙画报'
        : isEn
          ? 'THE FROG POST Classic Broadsheet'
          : 'THE FROG POST 经典晨报';

  // Stage 2: Dedicated API enrichment + topic relevance verification + frog voice injection
  const enrichment = await enrichCandidatesWithLlm({
    candidates: candidateSlice,
    slotRoles: initialRoles,
    taskSpec,
    publicationLabel,
    language,
    persona,
    personaManager,
    llmClient,
    budget,
    onLlmFallback: input.onLlmFallback,
  });

  // Drop candidates explicitly flagged as off-topic by the LLM relevance check (for non-wildcard topics)
  let selected: ScoredContentItem[] = candidateSlice;
  if (enrichment.llmUsed && !wildcard) {
    const onTopic = candidateSlice
      .filter((item) => {
        const meta = enrichment.enrichedByUid.get(item.uid);
        if (!meta) return true;
        return meta.isOnTopic && meta.relevanceScore >= 40;
      })
      .sort((a, b) => {
        const richA = isSubstantiveSource(a) ? 1 : 0;
        const richB = isSubstantiveSource(b) ? 1 : 0;
        if (richA !== richB) return richB - richA;
        const scoreA = enrichment.enrichedByUid.get(a.uid)?.relevanceScore ?? a.qualityScore;
        const scoreB = enrichment.enrichedByUid.get(b.uid)?.relevanceScore ?? b.qualityScore;
        return scoreB - scoreA;
      });
    if (onTopic.length > 0) {
      selected = onTopic;
    }
  }
  selected = prioritizeSubstantiveLead(selected.slice(0, targetCount));

  const finalRoles = assignSlotRolesForCandidates(selected, resolvedIssueType);
  const builtEntries = selected.map((item, idx) => ({
    role: finalRoles[idx] ?? 'feature',
    article: buildArticleFromItem(
      item,
      finalRoles[idx] ?? 'feature',
      language,
      persona,
      enrichment.enrichedByUid.get(item.uid),
      idx === 0 ? spotKind : undefined,
      input.verifiedMediaByUid?.get(item.uid),
    ),
  }));

  const leadArticle = builtEntries[0]!.article;
  const briefItems: EditionArticle[] = [];
  const featureArticles: EditionArticle[] = [];
  let treasurePick: EditionArticle | undefined;

  for (let idx = 1; idx < builtEntries.length; idx += 1) {
    const entry = builtEntries[idx]!;
    if (entry.role === 'brief' && briefItems.length < 6) {
      briefItems.push(entry.article);
    } else if (entry.role === 'treasure' && !treasurePick) {
      treasurePick = entry.article;
    } else {
      featureArticles.push(entry.article);
    }
  }
  const builtArticles = builtEntries.map((e) => e.article);

  const today = new Date().toISOString().slice(0, 10);
  const conciseTopic = formatConciseTopicLabel(taskSpec.topicSummary, isEn ? 48 : 26);
  const defaultNote = buildDefaultEditorNote(conciseTopic, builtArticles.length, persona, isEn);

  const draftPlan: EditionPlan = EditionPlanSchema.parse({
    editionId,
    issueNo,
    issueType: resolvedIssueType,
    themeId,
    language,
    title: enrichment.issueTitle ?? (isEn ? `${conciseTopic} · Desk Selection` : conciseTopic),
    subtitle:
      enrichment.issueSubtitle ??
      (isEn
        ? `${builtArticles.length} verified open-web ${builtArticles.length === 1 ? 'pick' : 'picks'} gathered for slow reading.`
        : `本期收录 ${builtArticles.length} 篇已核验出处的公开精选，适合案头慢读。`),
    topicBanner: conciseTopic,
    publishedDate: today,
    exploreDurationLabel: formatWindowLabel(taskSpec.durationMinutes),
    weatherLine: isEn ? 'Partly Sunny · Ideal for Slow Reading' : '微晴 · 宜读慢报',
    personaName: persona.name,
    frogEditorNote: enrichment.frogEditorNote ?? defaultNote,
    leadArticle,
    briefItems,
    featureArticles,
    treasurePick,
  });

  // Stage 3: Final pre-template quality, language, topic & frog-voice review pass
  input.onReviewStage?.();
  const { plan, report } = await reviewEditionBeforeTemplate({
    draftPlan,
    taskSpec,
    candidates: selected,
    persona,
    personaManager,
    llmClient,
    budget,
    llmEnrichmentUsed: enrichment.llmUsed,
  });
  input.onReviewStage?.(report);

  // Programmatic anti-hallucination assertion
  const allowedPool: AllowedSourceReference[] = selected.map((s) => ({
    uid: s.uid,
    canonicalUrl: s.canonicalUrl,
    evidenceLevel: s.evidenceLevel,
  }));
  const bindingCheck = validateEditionPlanBindings(plan, allowedPool);
  if (!bindingCheck.valid) {
    throw new Error(`EditionPlan binding check failed: ${bindingCheck.errors.join('; ')}`);
  }

  return plan;
}
