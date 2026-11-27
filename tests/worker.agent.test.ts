import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { FrogChatAgent } from '../src/worker/agent/chatAgent';
import { runEditorialBlueprintAgent } from '../src/worker/agent/editorialAgent';
import { runReActAgent, type ToolCapableLlm } from '../src/worker/agent/reactRunner';
import { AgentToolRegistry } from '../src/worker/agent/toolRegistry';
import { zodToJsonSchema } from '../src/worker/agent/types';
import type { BaseConnector, ContentItem } from '../src/worker/connectors/base';
import { ConnectorRegistry } from '../src/worker/connectors/registry';
import { openDatabase } from '../src/worker/db/client';
import { DialogueManager } from '../src/worker/dialogue/dialogueManager';
import { ExploreBudgetLimiter } from '../src/worker/explorer/budget';
import type { LlmToolRequest, LlmToolResponse, UnifiedLlmClient } from '../src/worker/llm/client';
import { MemoryService } from '../src/worker/memory/memoryService';
import { PersonaManager } from '../src/worker/persona/loader';

const ASSETS_DIR = join(process.cwd(), 'assets');

function createMockLlmSequence(responses: LlmToolResponse[]): ToolCapableLlm & {
  calls: LlmToolRequest[];
} {
  let idx = 0;
  const calls: LlmToolRequest[] = [];
  return {
    calls,
    async completeWithTools(req: LlmToolRequest): Promise<LlmToolResponse> {
      calls.push(req);
      const next = responses[idx] ?? responses[responses.length - 1]!;
      idx += 1;
      return next;
    },
  };
}

describe('Lightweight Agent Core (ToolRegistry + ReActRunner)', () => {
  it('converts Zod schemas into valid JSON Schema objects', () => {
    const schema = z.object({
      query: z.string().describe('Search query'),
      limit: z.number().int().optional(),
      tags: z.array(z.string()),
      mode: z.enum(['fast', 'deep']),
    });
    const json = zodToJsonSchema(schema);
    expect(json.type).toBe('object');
    expect(json.required).toEqual(['query', 'tags', 'mode']);
    expect((json.properties as Record<string, { type: string }>).limit?.type).toBe('integer');
  });

  it('validates tool args and returns recoverable error JSON on bad input', async () => {
    const registry = new AgentToolRegistry();
    registry.register({
      name: 'echo_num',
      description: 'Echoes a positive number',
      inputSchema: z.object({ count: z.number().int().min(1) }),
      execute: ({ count }) => ({ doubled: count * 2 }),
    });

    const ok = await registry.invoke('echo_num', { count: 4 });
    expect(ok.ok).toBe(true);
    expect(JSON.parse(ok.serialized)).toEqual({ doubled: 8 });

    const bad = await registry.invoke('echo_num', { count: 0 });
    expect(bad.ok).toBe(false);
    expect(bad.serialized).toContain('Invalid arguments');

    const missing = await registry.invoke('non_existent', {});
    expect(missing.ok).toBe(false);
    expect(missing.serialized).toContain('Unknown tool');
  });

  it('executes multi-step tool loop and injects convergence prompt near maxSteps', async () => {
    const registry = new AgentToolRegistry();
    registry.register({
      name: 'lookup',
      description: 'Lookup value',
      inputSchema: z.object({ key: z.string() }),
      execute: ({ key }) => ({ found: `val_${key}` }),
    });

    const mockLlm = createMockLlmSequence([
      {
        content: '',
        toolCalls: [{ id: 'c1', name: 'lookup', arguments: { key: 'a' } }],
        tokensUsed: 120,
        model: 'mock-model',
      },
      {
        content: '',
        toolCalls: [{ id: 'c2', name: 'lookup', arguments: { key: 'b' } }],
        tokensUsed: 140,
        model: 'mock-model',
      },
      {
        content: '呱，查完啦，答案是 val_a 和 val_b！',
        toolCalls: [],
        tokensUsed: 90,
        model: 'mock-model',
      },
    ]);

    const result = await runReActAgent({
      llm: mockLlm,
      systemPrompt: 'Test frog',
      initialMessages: [{ role: 'user', content: '查一下 a 和 b' }],
      registry,
      maxSteps: 3,
      convergencePrompt: 'Please wrap up now.',
    });

    expect(result.stoppedReason).toBe('completed');
    expect(result.stepsUsed).toBe(3);
    expect(result.tokensUsed).toBe(350);
    expect(result.traces).toHaveLength(2);
    expect(result.finalText).toContain('val_a');
    // Convergence prompt should have been injected before step 2 (maxSteps - 1)
    expect(
      mockLlm.calls[1]?.messages.some(
        (m) => m.role === 'user' && m.content === 'Please wrap up now.',
      ),
    ).toBe(true);
  });
});

describe('FrogChatAgent (Chat Mode + Tools + Soft Handoff)', () => {
  it('calls memory_save and soft-boundary handoff_editorial_task in chat mode', async () => {
    const dbHandle = openDatabase(':memory:');
    const memoryService = new MemoryService(dbHandle.db);
    const personaManager = new PersonaManager(ASSETS_DIR);
    const persona = personaManager.load('gentle_traveler');
    const launchEditorialTask = vi.fn(async (spec) => ({
      id: 'task_handoff_01',
      topicSummary: spec.topicSummary,
      durationMinutes: spec.durationMinutes,
      recurrence: spec.recurrence ?? null,
      issueType: spec.issueType,
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
      scheduledDueAt: new Date().toISOString(),
    }));

    const chatAgent = new FrogChatAgent({
      dialogueManager: new DialogueManager(),
      memoryService,
      personaManager,
      connectorRegistry: new ConnectorRegistry([]),
      listRecentEditions: async () => [],
      listRecentTasks: async () => [],
      launchEditorialTask,
    });

    const mockLlm = {
      isConfigured: () => true,
      ...createMockLlmSequence([
        {
          content: '',
          toolCalls: [
            {
              id: 'tc_mem',
              name: 'memory_save',
              arguments: { category: 'long_term', content: '喜欢独立像素游戏评测' },
            },
            {
              id: 'tc_handoff',
              name: 'handoff_editorial_task',
              arguments: {
                topics: ['独立像素游戏'],
                topicSummary: '独立像素游戏',
                preferredThemeId: 'frog_zine',
                maxItems: 5,
              },
            },
          ],
          tokensUsed: 200,
          model: 'mock-fast',
        },
        {
          content:
            '呱！我已经把你喜欢独立像素游戏记进小本本，顺便把画报采编单递给后台编辑部啦，咱们继续聊！',
          toolCalls: [],
          tokensUsed: 120,
          model: 'mock-fast',
        },
      ]),
    } as unknown as UnifiedLlmClient;

    const out = await chatAgent.handleTurn(
      {
        sessionId: 'sess_1',
        text: '记住我喜欢独立像素游戏，顺便帮我做一期 5 条的青蛙画报',
        mode: 'chat',
      },
      persona,
      mockLlm,
      'zh',
    );

    expect(out.dialogueState).toBe('ACTIVE');
    expect(out.launchedTaskId).toBe('task_handoff_01');
    expect(out.toolActivities).toContain('记入偏好小本本');
    expect(out.toolActivities).toContain('已派单给后台编报 Agent');
    expect(launchEditorialTask).toHaveBeenCalledTimes(1);

    const savedMems = await memoryService.listActive();
    expect(savedMems.some((m) => m.content.includes('独立像素游戏'))).toBe(true);
    dbHandle.close();
  });
});

describe('Lightweight Editorial Blueprint Agent (Autonomous Search + Multi-Source Synthesis + Blocks)', () => {
  it('runs search_sources -> self-corrects hallucinated UID -> commits compact multi-source blueprint with modular blocks', async () => {
    const stubItems: ContentItem[] = [
      {
        uid: 'src_bp_01',
        sourcePlatform: 'GitHub',
        title: 'TinyFrog-Agent: Compact TypeScript Blueprint Agent',
        author: 'pond-dev',
        canonicalUrl: 'https://example.com/tinyfrog-blueprint',
        fetchedAt: new Date().toISOString(),
        evidenceLevel: 'full_content',
        rawText:
          'Separating ReAct research planning from batch prose generation eliminates JSON truncation.',
        mediaUrls: [],
        tags: ['AI', 'Agent'],
        isEvergreen: true,
      },
      {
        uid: 'src_bp_02',
        sourcePlatform: 'HN',
        title: 'Modular Editorial Print Grids on A4',
        author: 'print-craft',
        canonicalUrl: 'https://example.com/modular-grids',
        fetchedAt: new Date().toISOString(),
        evidenceLevel: 'full_content',
        rawText:
          'Comparison panels and quote callouts bring hand-crafted rhythm to automated zines.',
        mediaUrls: [],
        tags: ['Design', 'Print'],
        isEvergreen: true,
      },
    ];

    const stubConnector: BaseConnector = {
      id: 'stub_search',
      supportedDomains: ['*'],
      requiresApiKey: false,
      async explore() {
        return stubItems;
      },
    };

    const personaManager = new PersonaManager(ASSETS_DIR);
    const persona = personaManager.load('gentle_traveler');
    const budget = new ExploreBudgetLimiter({ maxAgentSteps: 6, maxLlmTokens: 24_000 });
    const progressEvents: string[] = [];

    const mockLlm = {
      isConfigured: () => true,
      ...createMockLlmSequence([
        // Step 1: search_sources
        {
          content: '',
          toolCalls: [
            {
              id: 'bp_1',
              name: 'search_sources',
              arguments: { keywords: ['TypeScript Agent', 'A4 Print Grids'], focusArea: 'tech' },
            },
          ],
          tokensUsed: 180,
          model: 'mock-fast',
        },
        // Step 2: submit a hallucinated sourceUid -> Agent receives strict grounding rejection
        {
          content: '',
          toolCalls: [
            {
              id: 'bp_2',
              name: 'finalize_editorial_blueprint',
              arguments: {
                themeId: 'frog_zine',
                issueTitle: '轻量化 Agent 蓝图',
                issueSubtitle: '自主调研与分批写作的平衡之道',
                frogEditorNote:
                  '呱，今晚在灯下整理了轻量化 Agent 与模块化排版两篇好文，一起翻阅吧。',
                articleSlots: [{ articleId: 'lead_1', sourceUids: ['fake_uid_999'], role: 'lead' }],
                blocks: [],
              },
            },
          ],
          tokensUsed: 220,
          model: 'mock-fast',
        },
        // Step 3: self-corrected multi-source blueprint + modular blocks
        {
          content: '',
          toolCalls: [
            {
              id: 'bp_3',
              name: 'finalize_editorial_blueprint',
              arguments: {
                themeId: 'frog_zine',
                issueTitle: '轻量化 Agent 与纸页美学',
                issueSubtitle: '自主规划蓝图 + 稳态分批撰稿的新架构实践',
                frogEditorNote:
                  '呱，把两篇互补的技术观察合在一期画报里，既保留自主思考，又不怕长文截断。',
                articleSlots: [
                  {
                    articleId: 'syn_lead',
                    sourceUids: ['src_bp_01', 'src_bp_02'],
                    role: 'lead',
                    angle: '对比两段式蓝图 Agent 与传统大一统工具调用的稳定性优势',
                    spotKind: 'tech',
                  },
                ],
                blocks: [
                  {
                    id: 'blk_quote',
                    kind: 'quote_callout',
                    heading: '本期案头金句',
                    quoteText: '让 Agent 专注思考与决策，把大段写作交给稳态分批管线。',
                    frogComment: '呱，轻装上阵才跑得又快又稳！',
                    articleIds: [],
                  },
                ],
              },
            },
          ],
          tokensUsed: 260,
          model: 'mock-fast',
        },
      ]),
    } as unknown as UnifiedLlmClient;

    const outcome = await runEditorialBlueprintAgent({
      taskId: 'task_bp_01',
      issueNo: 10,
      taskSpec: {
        topicSummary: '轻量化 Agent 与排版',
        topics: ['轻量化 Agent', '排版'],
        durationMinutes: 5,
        issueType: 'auto',
        minItems: 1,
        maxItems: 4,
      },
      language: 'zh',
      persona,
      personaManager,
      memories: [],
      deliveredSet: new Set(),
      registry: new ConnectorRegistry([stubConnector]),
      llmClient: mockLlm,
      budget,
      enableWebEnrichment: false,
      emitEvent: (ev) => {
        if (ev.type === 'task.progress') progressEvents.push(ev.payload.message);
      },
    });

    expect(outcome.blueprint).not.toBeNull();
    expect(outcome.blueprint!.themeId).toBe('frog_zine');
    expect(outcome.blueprint!.articleSlots[0]?.sourceUids).toEqual(['src_bp_01', 'src_bp_02']);
    expect(outcome.blueprint!.blocks).toHaveLength(1);
    expect(outcome.stepsUsed).toBe(3);
    expect(progressEvents.length).toBeGreaterThan(0);
  });
});
