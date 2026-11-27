import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parsePaperboyProtocolUrl,
  type WorkerEvent,
  type WorkerRpcContract,
  type WorkerRpcMethod,
} from '@shared/index';
import type { BaseConnector, ContentItem, ExploreQuery } from '../src/worker/connectors/base';
import { ConnectorRegistry } from '../src/worker/connectors/registry';
import { editions, exploreTasks } from '../src/worker/db/schema';
import { WorkerRuntime } from '../src/worker/runtime';

const assetsDir = resolve(process.cwd(), 'assets');

let reqSeq = 0;
async function invokeRpc<M extends WorkerRpcMethod>(
  runtime: WorkerRuntime,
  method: M,
  params: WorkerRpcContract[M]['params'],
): Promise<WorkerRpcContract[M]['result']> {
  reqSeq += 1;
  const res = await runtime.handleRequest({
    kind: 'rpc:request',
    id: `req_${reqSeq}`,
    method,
    params,
  });
  if (!res.ok) {
    throw new Error(`RPC ${method} failed: ${res.error.code} ${res.error.message}`);
  }
  return res.result as WorkerRpcContract[M]['result'];
}

class MockAnimeConnector implements BaseConnector {
  readonly id = 'mock_bangumi';
  readonly name = 'Mock Bangumi';
  readonly supportedDomains = ['anime', 'game', 'general'];
  readonly requiresApiKey = false;

  async explore(_query: ExploreQuery): Promise<ContentItem[]> {
    return [
      {
        uid: 'bgm_e2e_01',
        sourcePlatform: 'Bangumi',
        title: '《雨夜电车与旧书店》十月作画特辑',
        author: '新番档案',
        canonicalUrl: 'https://bgm.tv/subject/9001',
        publishedAt: '2026-11-25',
        fetchedAt: '2026-11-26T00:00:00.000Z',
        evidenceLevel: 'full_content',
        rawText: '手绘赛璐璐光影叠加雨夜复古商店街，六分钟无对白长镜头收获高分口碑。',
        mediaUrls: [],
        tags: ['动漫', '新番', '作画'],
        isEvergreen: true,
      },
      {
        uid: 'steam_e2e_02',
        sourcePlatform: 'Steam',
        title: '《像素邮差物语》中文试玩版上线',
        author: 'Tide & Ink',
        canonicalUrl: 'https://store.steampowered.com/app/9002',
        publishedAt: '2026-11-25',
        fetchedAt: '2026-11-26T00:00:00.000Z',
        evidenceLevel: 'full_content',
        rawText: '海滨小镇骑单车送报冒险，全作柔和暖色像素美术。',
        mediaUrls: [],
        tags: ['独立游戏', '像素'],
        isEvergreen: true,
      },
      {
        uid: 'bgm_e2e_03',
        sourcePlatform: 'Bangumi',
        title: '十月冷门治愈向动画分镜访谈整理',
        author: '作画周报',
        canonicalUrl: 'https://bgm.tv/subject/9003',
        publishedAt: '2026-11-25',
        fetchedAt: '2026-11-26T00:00:00.000Z',
        evidenceLevel: 'full_content',
        rawText: '分镜师分享如何用低饱和暖纸色调与雨夜镜头塑造沉浸节奏。',
        mediaUrls: [],
        tags: ['动漫', '美术'],
        isEvergreen: true,
      },
    ];
  }
}

class SparseTwoItemConnector implements BaseConnector {
  readonly id = 'sparse_two';
  readonly name = 'Sparse Two Items';
  readonly supportedDomains = ['general', 'tech'];
  readonly requiresApiKey = false;

  async explore(): Promise<ContentItem[]> {
    return [
      {
        uid: 'sp_1',
        sourcePlatform: 'GitHub',
        title: 'Only Item One',
        canonicalUrl: 'https://github.com/example/sp1',
        fetchedAt: '2026-11-26T00:00:00.000Z',
        evidenceLevel: 'full_content',
        rawText: 'First verified item.',
        mediaUrls: [],
        tags: ['开源'],
        isEvergreen: true,
      },
      {
        uid: 'sp_2',
        sourcePlatform: 'GitHub',
        title: 'Only Item Two',
        canonicalUrl: 'https://github.com/example/sp2',
        fetchedAt: '2026-11-26T00:00:00.000Z',
        evidenceLevel: 'full_content',
        rawText: 'Second verified item.',
        mediaUrls: [],
        tags: ['开源'],
        isEvergreen: true,
      },
    ];
  }
}

class OfflineFailingConnector implements BaseConnector {
  readonly id = 'offline_fail';
  readonly name = 'Offline Failing Source';
  readonly supportedDomains = ['general', 'tech', 'anime', 'game'];
  readonly requiresApiKey = false;

  async explore(): Promise<ContentItem[]> {
    throw new Error('ENOTFOUND offline.example.test');
  }
}

async function waitForEvent<T extends WorkerEvent['type']>(
  events: WorkerEvent[],
  type: T,
  timeoutMs = 3000,
): Promise<Extract<WorkerEvent, { type: T }>> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = events.find((e): e is Extract<WorkerEvent, { type: T }> => e.type === type);
    if (found) return found;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`Timed out waiting for worker event: ${type}`);
}

describe('End-to-End Closed Loop & Resilience', () => {
  it('completes Dialogue -> Anime Zine Explore -> Render -> Claim -> PDF Feedback -> Memory loop', async () => {
    const events: WorkerEvent[] = [];
    const registry = new ConnectorRegistry();
    registry.register(new MockAnimeConnector());

    const runtime = new WorkerRuntime({
      appDataDir: tmpdir(),
      assetsDir,
      version: '0.1.0',
      dbPath: ':memory:',
      connectorRegistry: registry,
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: (e) => events.push(e),
    });

    try {
      // 1. Single-sentence guided dialogue picking anime_zine + item cap
      const t1 = await invokeRpc(runtime, 'chat:turn', {
        sessionId: 'e2e',
        text: '帮我快速逛5分钟动漫和独立游戏，最多 6 条做成漫画风蛙刊',
      });
      expect(t1.dialogueState).toBe('CONFIRMING');
      expect(t1.replyText).toContain('FROG! 蛙刊');

      // 2. Confirm departure -> triggers ExplorerAgent immediately (duration <= 15m)
      const t2 = await invokeRpc(runtime, 'chat:turn', {
        sessionId: 'e2e',
        text: '确认出发',
        quickReplyId: 'confirm_go',
      });
      expect(t2.dialogueState).toBe('ACTIVE');

      const renderEvent = await waitForEvent(events, 'edition.ready_to_render');
      expect(renderEvent.payload.themeId).toBe('anime_zine');
      expect(renderEvent.payload.html).not.toMatch(/<script[\s>]/i);
      expect(renderEvent.payload.html).toContain('FROG<span class="bang">!</span>');
      expect(events.some((e) => e.type === 'task.progress')).toBe(true);

      // Extract real embedded paperboyfrog://feedback link from rendered HTML
      const rawFeedbackLink = renderEvent.payload.html.match(/paperboyfrog:\/\/[^"']+/)?.[0];
      expect(rawFeedbackLink).toBeTruthy();
      const parsedProtocol = parsePaperboyProtocolUrl(rawFeedbackLink!.replace(/&amp;/g, '&'));
      expect(parsedProtocol.ok).toBe(true);

      // 3. Simulate Main finishing Chromium printToPDF -> edition:mark-rendered
      const marked = await invokeRpc(runtime, 'edition:mark-rendered', {
        editionId: renderEvent.payload.editionId,
        pdfPath: '/tmp/staged_e2e_anime.pdf',
        qaReportJson: JSON.stringify({ passed: true, pageCount: 2 }),
      });
      expect(marked.status).toBe('ready_to_claim');

      // 4. Verify edition:list shows the ready edition
      const archive = await invokeRpc(runtime, 'edition:list', undefined);
      expect(archive).toHaveLength(1);
      expect(archive[0]!.status).toBe('ready_to_claim');
      expect(archive[0]!.themeId).toBe('anime_zine');

      // 5. Claim edition -> transitions to claimed & clears pending queue
      const claimed = await invokeRpc(runtime, 'edition:claim', {
        editionId: renderEvent.payload.editionId,
        deliveredPath: '/tmp/Desktop/PaperboyFrog_Issues/e2e_anime.pdf',
      });
      expect(claimed.editionId).toBe(renderEvent.payload.editionId);

      const pendingAfter = await invokeRpc(runtime, 'edition:pending', undefined);
      expect(pendingAfter).toHaveLength(0);

      // 6. Submit PDF feedback protocol link -> frog happy_hop + memory recorded
      if (parsedProtocol.ok) {
        const fb = await invokeRpc(runtime, 'feedback:submit', {
          ...parsedProtocol.feedback,
          source: 'protocol',
        });
        expect(fb.recorded).toBe(true);
        expect(fb.reaction).toBe('happy_hop');
      }

      const memories = await invokeRpc(runtime, 'memory:list', undefined);
      expect(memories.length).toBeGreaterThanOrEqual(2);
    } finally {
      await invokeRpc(runtime, 'worker:shutdown', undefined);
    }
  });

  it('supports one-click sample printing for all 3 themes and marks render failures safely', async () => {
    const events: WorkerEvent[] = [];
    const runtime = new WorkerRuntime({
      appDataDir: tmpdir(),
      assetsDir,
      version: '0.1.0',
      dbPath: ':memory:',
      connectorRegistry: new ConnectorRegistry(),
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: (e) => events.push(e),
    });

    try {
      for (const themeId of ['classic_newspaper', 'frog_zine', 'anime_zine'] as const) {
        const sample = await invokeRpc(runtime, 'edition:sample', { themeId });
        expect(sample.themeId).toBe(themeId);
        expect(sample.status).toBe('rendering');
      }

      const renderEvents = events.filter((e) => e.type === 'edition.ready_to_render');
      expect(renderEvents).toHaveLength(3);
      for (const ev of renderEvents) {
        expect(ev.payload.html).not.toMatch(/<script[\s>]/i);
      }

      // Simulate a Chromium print failure on the last sample -> status becomes 'failed'
      const lastEditionId = renderEvents[2]!.payload.editionId;
      const failRes = await invokeRpc(runtime, 'edition:mark-failed', {
        editionId: lastEditionId,
        errorMessage: 'Simulated print timeout',
      });
      expect(failRes.updated).toBe(true);

      const archive = await invokeRpc(runtime, 'edition:list', undefined);
      const failed = archive.find((e) => e.id === lastEditionId);
      expect(failed?.status).toBe('failed');
    } finally {
      await invokeRpc(runtime, 'worker:shutdown', undefined);
    }
  });

  it('degrades gracefully when offline and recovers interrupted work on restart', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'paperboy-e2e-'));
    const dbPath = join(dir, 'data.db');
    const events: WorkerEvent[] = [];
    const registry = new ConnectorRegistry();
    registry.register(new OfflineFailingConnector());

    const rt1 = new WorkerRuntime({
      appDataDir: dir,
      assetsDir,
      version: '0.1.0',
      dbPath,
      connectorRegistry: registry,
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: (e) => events.push(e),
    });

    try {
      // Offline explore should emit empty progress & confused pet reaction without throwing
      await invokeRpc(rt1, 'task:create', {
        topicSummary: '离线测试',
        topics: ['科技与开源'],
        durationMinutes: 5,
        issueType: 'auto',
        minItems: 3,
        maxItems: 7,
      });

      const reaction = await waitForEvent(events, 'pet.react');
      expect(reaction.payload.action).toBe('confused');
      expect(events.some((e) => e.type === 'task.progress' && e.payload.stage === 'empty')).toBe(
        true,
      );

      // Seed simulated crash leftovers ('exploring' task + 'rendering' edition)
      const now = new Date().toISOString();
      await rt1.getDatabaseHandle().db.insert(exploreTasks).values({
        id: 'task_crashed',
        topicSummary: '中断任务',
        specJson: '{}',
        durationMinutes: 5,
        status: 'exploring',
        tokenBudget: 1000,
        tokensUsed: 0,
        createdAt: now,
      });
      await rt1.getDatabaseHandle().db.insert(editions).values({
        id: 'ed_crashed',
        issueNo: 99,
        taskId: null,
        issueType: 'newspaper',
        themeId: 'classic_newspaper',
        title: '中断印刷',
        planJson: '{}',
        status: 'rendering',
        createdAt: now,
      });
    } finally {
      await invokeRpc(rt1, 'worker:shutdown', undefined);
    }

    // Boot a second runtime on the same SQLite file -> interrupted work must be cleaned up
    const rt2 = new WorkerRuntime({
      appDataDir: dir,
      assetsDir,
      version: '0.1.0',
      dbPath,
      connectorRegistry: new ConnectorRegistry(),
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: () => undefined,
    });

    try {
      const archive = await invokeRpc(rt2, 'edition:list', undefined);
      const tasks = await invokeRpc(rt2, 'task:list', undefined);
      expect(archive.find((e) => e.id === 'ed_crashed')?.status).toBe('failed');
      expect(tasks.find((t) => t.id === 'task_crashed')?.status).toBe('failed');
    } finally {
      await invokeRpc(rt2, 'worker:shutdown', undefined);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('publishes 1-item or 2-item editions when requested (no forced 3-item minimum floor)', async () => {
    const events: WorkerEvent[] = [];
    const registry = new ConnectorRegistry();
    registry.register(new SparseTwoItemConnector());

    const runtime = new WorkerRuntime({
      appDataDir: tmpdir(),
      assetsDir,
      version: '0.1.0',
      dbPath: ':memory:',
      connectorRegistry: registry,
      enableScheduler: false,
      enableWebEnrichment: false,
      emitEvent: (e) => events.push(e),
    });

    try {
      await invokeRpc(runtime, 'task:create', {
        topicSummary: '双篇精选测试',
        topics: ['科技与开源'],
        durationMinutes: 5,
        issueType: 'newspaper',
        minItems: 1,
        maxItems: 2,
      });

      const renderEvent = await waitForEvent(events, 'edition.ready_to_render');
      expect(renderEvent.payload.html).toContain('Only Item One');
      expect(renderEvent.payload.html).toContain('Only Item Two');
    } finally {
      await invokeRpc(runtime, 'worker:shutdown', undefined);
    }
  });
});
