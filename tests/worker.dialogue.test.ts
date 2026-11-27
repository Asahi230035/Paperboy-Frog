import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { findPresetById, isLocalLlmEndpoint, LLM_PROVIDER_PRESETS } from '@shared/llmPresets';
import { LlmConfigSchema } from '@shared/types';
import { DialogueManager, extractDialogueSlots } from '../src/worker/dialogue/dialogueManager';
import { ExploreBudgetLimiter } from '../src/worker/explorer/budget';
import { curateEditionPlan, type ScoredContentItem } from '../src/worker/explorer/curator';
import { UnifiedLlmClient } from '../src/worker/llm/client';
import { PersonaManager } from '../src/worker/persona/loader';

const assetsDir = resolve(process.cwd(), 'assets');

describe('PersonaManager & Guided DialogueManager', () => {
  it('loads and validates gentle_traveler.yaml from assets/personas', () => {
    const manager = new PersonaManager(assetsDir);
    const persona = manager.load('gentle_traveler');
    expect(persona.id).toBe('gentle_traveler');
    expect(persona.name).toBe('治愈系小旅人');
    expect(persona.onboarding_style.greeting).toContain('呱');
    expect(persona.feedback_lines.up).toContain('小本本');
  });

  it('guides a new user through 3 direct turns (topic -> format -> count -> confirm) with no hollow duration step', () => {
    const persona = new PersonaManager(assetsDir).load('gentle_traveler');
    const dm = new DialogueManager();

    // Turn 1: pick topic -> goes straight to GUIDING_FORMAT (zero fake duration step)
    const t1 = dm.handleTurn(
      { sessionId: 's1', text: '科技与开源', quickReplyId: 'topic_tech' },
      persona,
    );
    expect(t1.output.dialogueState).toBe('GUIDING_FORMAT');
    expect(t1.output.quickReplies.length).toBeGreaterThanOrEqual(3);
    expect(t1.confirmedTaskSpec).toBeUndefined();

    // Turn 2: pick magazine -> moves to GUIDING_COUNT
    const t2 = dm.handleTurn(
      { sessionId: 's1', text: '做成青蛙杂志', quickReplyId: 'fmt_zine' },
      persona,
    );
    expect(t2.output.dialogueState).toBe('GUIDING_COUNT');
    expect(t2.output.quickReplies.some((q) => q.id === 'count_7')).toBe(true);

    // Turn 3: pick target item count -> moves to CONFIRMING
    const t3 = dm.handleTurn(
      { sessionId: 's1', text: '收录12条', quickReplyId: 'count_12' },
      persona,
    );
    expect(t3.output.dialogueState).toBe('CONFIRMING');
    expect(t3.output.replyText).toContain('FROG ZINE');
    expect(t3.output.replyText).toContain('12 条');

    // Turn 4: confirm departure -> runs immediately
    const t4 = dm.handleTurn(
      { sessionId: 's1', text: '确认出发', quickReplyId: 'confirm_go' },
      persona,
    );
    expect(t4.output.dialogueState).toBe('ACTIVE');
    expect(t4.output.autoCloseMs).toBeGreaterThan(0);
    expect(t4.confirmedTaskSpec).toEqual({
      topicSummary: '科技与开源',
      topics: ['科技与开源'],
      durationMinutes: 5,
      recurrence: undefined,
      issueType: 'magazine',
      minItems: 1,
      maxItems: 12,
      preferredThemeId: 'frog_zine',
    });
  });

  it('fast-paths an experienced user single-sentence prompt directly to CONFIRMING', () => {
    const persona = new PersonaManager(assetsDir).load('gentle_traveler');
    const dm = new DialogueManager();

    const slots = extractDialogueSlots(
      '帮我找找独立游戏和近期有趣开源项目，最多 8 篇出一份青蛙杂志',
    );
    expect(slots.topics).toContain('独立游戏');
    expect(slots.topics).toContain('科技与开源');
    expect(slots.issueType).toBe('magazine');
    expect(slots.preferredThemeId).toBe('frog_zine');
    expect(slots.maxItems).toBe(8);

    const turn = dm.handleTurn(
      {
        sessionId: 'fast',
        text: '帮我找找独立游戏和近期有趣开源项目，最多 8 篇出一份青蛙杂志',
      },
      persona,
    );
    expect(turn.output.dialogueState).toBe('CONFIRMING');

    const confirm = dm.handleTurn({ sessionId: 'fast', text: '好呀出发' }, persona);
    expect(confirm.output.dialogueState).toBe('ACTIVE');
    expect(confirm.confirmedTaskSpec?.durationMinutes).toBe(5);
    expect(confirm.confirmedTaskSpec?.issueType).toBe('magazine');
    expect(confirm.confirmedTaskSpec?.maxItems).toBe(8);
  });

  it('supports explicit anime_zine selection and auto-routes anime topics to anime_zine in curator', async () => {
    const personaManager = new PersonaManager(assetsDir);
    const persona = personaManager.load('gentle_traveler');
    const dm = new DialogueManager();

    // Selecting anime_zine format + count after tech topic must NOT inject anime as a topic
    dm.handleTurn({ sessionId: 'anime', text: '科技与开源', quickReplyId: 'topic_tech' }, persona);
    const formatTurn = dm.handleTurn(
      { sessionId: 'anime', text: '做成漫画风蛙刊', quickReplyId: 'fmt_anime_zine' },
      persona,
    );
    expect(formatTurn.output.dialogueState).toBe('GUIDING_COUNT');

    const countTurn = dm.handleTurn(
      { sessionId: 'anime', text: '10', quickReplyId: undefined },
      persona,
    );
    expect(countTurn.output.dialogueState).toBe('CONFIRMING');
    expect(countTurn.output.replyText).toContain('FROG! 蛙刊');
    expect(countTurn.output.replyText).toContain('10 条');

    const confirmed = dm.handleTurn(
      { sessionId: 'anime', text: '确认出发', quickReplyId: 'confirm_go' },
      persona,
    );
    expect(confirmed.confirmedTaskSpec?.preferredThemeId).toBe('anime_zine');
    expect(confirmed.confirmedTaskSpec?.topics).toEqual(['科技与开源']);
    expect(confirmed.confirmedTaskSpec?.maxItems).toBe(10);

    // Auto-mode curator routes anime/Bangumi tasks to anime_zine
    const sampleCandidates: ScoredContentItem[] = [
      {
        uid: 'bgm_01',
        sourcePlatform: 'Bangumi',
        title: '十月新番作画精选',
        canonicalUrl: 'https://bgm.tv/subject/1001',
        fetchedAt: '2026-11-26T00:00:00.000Z',
        evidenceLevel: 'full_content',
        rawText: '十月新番作画表现出色，长镜头光影流畅自然。',
        mediaUrls: [],
        tags: ['动漫', '新番'],
        isEvergreen: true,
        clusterKey: 'anime_01',
        secondarySources: [],
        qualityScore: 88,
      },
    ];

    const autoPlan = await curateEditionPlan({
      editionId: 'ed_auto_anime',
      issueNo: 1,
      taskSpec: {
        topicSummary: '动漫与新番',
        topics: ['动漫与新番'],
        durationMinutes: 10,
        issueType: 'auto',
        minItems: 3,
        maxItems: 7,
      },
      candidates: sampleCandidates,
      persona,
      personaManager,
      llmClient: null,
      budget: new ExploreBudgetLimiter(),
    });
    expect(autoPlan.themeId).toBe('anime_zine');
    expect(autoPlan.issueType).toBe('magazine');
  });

  it('supports specifying English/Chinese PDF language in chat and produces rich multi-paragraph curation', async () => {
    const personaManager = new PersonaManager(assetsDir);
    const persona = personaManager.load('gentle_traveler');
    const dm = new DialogueManager();

    // One-sentence prompt requesting English edition + count
    const t1 = dm.handleTurn(
      {
        sessionId: 'lang_chat',
        text: '帮我逛 5 分钟科技与开源，收录 6 篇出一份英文版晨报',
      },
      persona,
    );
    expect(t1.output.dialogueState).toBe('CONFIRMING');
    expect(t1.output.replyText).toContain('English 英文版');
    expect(t1.output.quickReplies.some((q) => q.id === 'lang_zh')).toBe(true);

    // Toggle back to Chinese via quick reply, then back to English
    const toggledZh = dm.handleTurn(
      { sessionId: 'lang_chat', text: '改用中文版', quickReplyId: 'lang_zh' },
      persona,
    );
    expect(toggledZh.output.replyText).toContain('中文版');
    expect(toggledZh.output.quickReplies.some((q) => q.id === 'lang_en')).toBe(true);

    const toggledEn = dm.handleTurn(
      { sessionId: 'lang_chat', text: '改用英文版', quickReplyId: 'lang_en' },
      persona,
    );
    expect(toggledEn.output.replyText).toContain('English 英文版');

    const confirmed = dm.handleTurn(
      { sessionId: 'lang_chat', text: '确认出发', quickReplyId: 'confirm_go' },
      persona,
    );
    expect(confirmed.confirmedTaskSpec?.language).toBe('en');

    // Verify rich multi-paragraph fallback narration & English plan output
    const richCandidate: ScoredContentItem = {
      uid: 'rich_01',
      sourcePlatform: 'GitHub',
      title: 'Local-First Desktop Publishing Engine',
      canonicalUrl: 'https://github.com/example/local-press',
      fetchedAt: '2026-11-26T00:00:00.000Z',
      evidenceLevel: 'full_content',
      rawText: [
        'This open-source project explores how local-first desktop apps can compile curated reading digests without cloud lock-in. It relies on deterministic HTML-to-PDF rendering and local SQLite persistence.',
        'In benchmark tests across 200 real blog posts, the Readability extractor preserved clean multi-paragraph structure while stripping navigation chrome and tracking pixels.',
        'Contributors highlighted that separating raw source extraction from editorial summarization makes every paragraph verifiable against its original URL.',
      ].join('\n\n'),
      mediaUrls: [],
      tags: ['Open Source', 'Local-First'],
      isEvergreen: true,
      clusterKey: 'local_press',
      secondarySources: [],
      qualityScore: 92,
    };

    const plan = await curateEditionPlan({
      editionId: 'ed_en_rich',
      issueNo: 2,
      taskSpec: confirmed.confirmedTaskSpec!,
      language: 'en',
      candidates: [richCandidate],
      persona,
      personaManager,
      llmClient: null,
      budget: new ExploreBudgetLimiter(),
    });
    expect(plan.language).toBe('en');
    expect(plan.leadArticle.paragraphs.length).toBeGreaterThanOrEqual(2);
    expect(plan.leadArticle.sources[0]?.label).toBe('Read Source');
  });

  it('provides diverse LLM provider presets and allows keyless local Ollama endpoints', async () => {
    expect(LLM_PROVIDER_PRESETS.length).toBeGreaterThanOrEqual(10);
    expect(findPresetById('deepseek')?.baseUrl).toContain('deepseek.com');
    expect(findPresetById('ollama')?.requiresApiKey).toBe(false);
    expect(isLocalLlmEndpoint('http://localhost:11434/v1')).toBe(true);
    expect(isLocalLlmEndpoint('https://api.openai.com/v1')).toBe(false);

    const localClient = new UnifiedLlmClient(
      LlmConfigSchema.parse({
        presetId: 'ollama',
        provider: 'openai-compatible',
        baseUrl: 'http://localhost:11434/v1',
        model: 'qwen2.5:14b',
      }),
      null,
    );
    expect(localClient.isConfigured()).toBe(true);

    const remoteWithoutKey = new UnifiedLlmClient(
      LlmConfigSchema.parse({
        presetId: 'deepseek',
        provider: 'openai-compatible',
        baseUrl: 'https://api.deepseek.com/v1',
        model: 'deepseek-chat',
      }),
      null,
    );
    expect(remoteWithoutKey.isConfigured()).toBe(false);
    const testRes = await remoteWithoutKey.testConnection();
    expect(testRes.ok).toBe(false);
  });

  it('allows user-specified 1-item or 2-item counts with no 3-item floor and preserves specific custom topics', () => {
    const slots1 = extractDialogueSlots('帮我查查手冲咖啡器具评测，只要 1 条做成经典晨报');
    expect(slots1.topics).toEqual(['手冲咖啡器具评测']);
    expect(slots1.maxItems).toBe(1);
    expect(slots1.issueType).toBe('newspaper');

    // Specific AI sub-topic must NOT be flattened to generic "科技与开源"
    const slots2 = extractDialogueSlots('我想看 AI Agent 框架评测，返回 2 条做成青蛙杂志');
    expect(slots2.topics[0]).toContain('Agent');
    expect(slots2.maxItems).toBe(2);
    expect(slots2.issueType).toBe('magazine');
  });
});
