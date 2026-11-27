import { z } from 'zod';
import {
  EditorialLanguageSchema,
  EditorialThemeIdSchema,
  IssueTypeSchema,
  MemoryCategorySchema,
  type EditionSummary,
  type ExploreTask,
  type ExploreTaskCreate,
} from '@shared/types';
import type { ConnectorRegistry } from '../connectors/registry';
import { fetchAndExtractWebArticle } from '../connectors/webExtractor';
import type { MemoryService } from '../memory/memoryService';
import { AgentToolRegistry } from './toolRegistry';

export interface ChatToolsDeps {
  memoryService: MemoryService;
  connectorRegistry: ConnectorRegistry;
  defaultLanguage: 'zh' | 'en';
  listRecentEditions: () => Promise<EditionSummary[]>;
  listRecentTasks: () => Promise<ExploreTask[]>;
  onHandoffEditorialTask: (spec: ExploreTaskCreate) => Promise<ExploreTask>;
}

export interface ChatTurnSideEffects {
  launchedTask?: ExploreTask;
  toolLabels: string[];
}

export function buildChatToolRegistry(
  deps: ChatToolsDeps,
  sideEffects: ChatTurnSideEffects,
): AgentToolRegistry {
  const registry = new AgentToolRegistry();

  // 1. Memory inspection
  registry.register({
    name: 'memory_list',
    description:
      'List the user’s saved reading interests, preferences, goals, and negative filters from local memory.',
    statusLabel: '翻看小本本里的偏好记忆',
    inputSchema: z.object({}),
    execute: async () => {
      sideEffects.toolLabels.push('查阅记忆小本本');
      const items = await deps.memoryService.listActive();
      return {
        ok: true,
        count: items.length,
        memories: items.slice(0, 20).map((m) => ({
          id: m.id,
          category: m.category,
          content: m.content,
        })),
      };
    },
  });

  // 2. Save preference memory
  registry.register({
    name: 'memory_save',
    description:
      'Save a user reading preference, interest topic, aesthetic style, or topic to avoid ("negative") into local memory.',
    statusLabel: '用铅笔记进小本本',
    inputSchema: z.object({
      category: MemoryCategorySchema.describe('long_term | goal | tracking | negative | aesthetic'),
      content: z.string().trim().min(2).max(200).describe('Concise memory note'),
    }),
    execute: async (input) => {
      sideEffects.toolLabels.push('记入偏好小本本');
      const saved = await deps.memoryService.add(input.category, input.content, 0.92, 'frog_chat');
      return {
        ok: true,
        id: saved.id,
        category: saved.category,
        content: saved.content,
        summary: `已记住：${saved.content}`,
      };
    },
  });

  // 3. Delete preference memory
  registry.register({
    name: 'memory_delete',
    description:
      'Remove an outdated or unwanted preference memory by its ID (call memory_list first if you need the ID).',
    statusLabel: '从本子上轻轻划掉一条记忆',
    inputSchema: z.object({
      id: z.string().trim().min(1),
    }),
    execute: async (input) => {
      sideEffects.toolLabels.push('清理一条记忆');
      const deleted = await deps.memoryService.softDelete(input.id);
      return { ok: deleted, id: input.id };
    },
  });

  // 4. Lightweight quick search for casual chat
  registry.register({
    name: 'quick_search',
    description:
      'Run a fast, lightweight open-web search (returns 3-4 concise leads) to answer a casual question or chat about a recent topic.',
    statusLabel: '探头去网上快搜一眼',
    inputSchema: z.object({
      query: z.string().trim().min(2).max(100),
    }),
    execute: async (input) => {
      sideEffects.toolLabels.push(`快搜「${input.query.slice(0, 14)}」`);
      const connectors = deps.connectorRegistry.selectForQuery(
        {
          topics: [input.query],
          keywords: [input.query],
          issueType: 'auto',
          language: deps.defaultLanguage,
        },
        2,
      );
      const settled = await Promise.allSettled(
        connectors.map((c) =>
          c.explore(
            {
              topics: [input.query],
              keywords: [input.query],
              issueType: 'auto',
              language: deps.defaultLanguage,
            },
            3,
          ),
        ),
      );
      const hits = settled
        .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
        .slice(0, 4)
        .map((item) => ({
          platform: item.sourcePlatform,
          title: item.title,
          url: item.canonicalUrl,
          snippet: (item.rawText ?? '').slice(0, 240),
        }));

      return {
        ok: true,
        count: hits.length,
        results: hits,
        summary: `找到 ${hits.length} 条速查线索`,
      };
    },
  });

  // 5. Read a webpage link shared by the user
  registry.register({
    name: 'read_webpage',
    description:
      'Fetch and read a public http(s) webpage URL shared by the user so you can briefly summarize or chat about it.',
    statusLabel: '凑近读一下这个网页',
    inputSchema: z.object({
      url: z.string().trim().url(),
    }),
    execute: async (input) => {
      sideEffects.toolLabels.push('速读网页');
      const extracted = await fetchAndExtractWebArticle(input.url, 8_000);
      if (!extracted) {
        return { ok: false, error: 'Failed to fetch or extract readable text from that URL.' };
      }
      return {
        ok: true,
        title: extracted.extracted.title ?? '',
        author: extracted.extracted.author ?? '',
        excerpt: extracted.extracted.textContent.slice(0, 1800),
        imageCount: extracted.extracted.candidateImages.length,
      };
    },
  });

  // 6. Inspect recent editions & background editorial status
  registry.register({
    name: 'list_recent_editions',
    description:
      'Check recent published/pending newspaper & magazine editions and any currently running editorial tasks.',
    statusLabel: '翻翻报袋里的刊物清单',
    inputSchema: z.object({}),
    execute: async () => {
      sideEffects.toolLabels.push('查看刊物与进度');
      const [editions, tasks] = await Promise.all([
        deps.listRecentEditions(),
        deps.listRecentTasks(),
      ]);
      return {
        ok: true,
        editions: editions.slice(0, 6).map((e) => ({
          issueNo: e.issueNo,
          title: e.title,
          themeId: e.themeId,
          status: e.status,
          createdAt: e.createdAt.slice(0, 10),
        })),
        activeTasks: tasks.slice(0, 4).map((t) => ({
          id: t.id,
          topicSummary: t.topicSummary,
          status: t.status,
        })),
      };
    },
  });

  // 7. Soft-boundary handoff to background editorial Work Mode
  registry.register({
    name: 'handoff_editorial_task',
    description:
      'Hand off a confirmed newspaper/magazine creation request to the background Editorial Work Agent (runs asynchronously so the user can keep chatting). ONLY call this when the user explicitly wants to produce/generate an issue.',
    statusLabel: '把采编单递给后台编辑部',
    inputSchema: z.object({
      topics: z.array(z.string().trim().min(1).max(60)).min(1).max(4),
      topicSummary: z.string().trim().min(1).max(120),
      issueType: IssueTypeSchema.optional().describe('newspaper | magazine | auto'),
      preferredThemeId: EditorialThemeIdSchema.optional().describe(
        'classic_newspaper | frog_zine | anime_zine',
      ),
      maxItems: z.number().int().min(1).max(20).optional(),
      language: EditorialLanguageSchema.optional(),
      recurrence: z.enum(['daily']).optional(),
    }),
    execute: async (input) => {
      sideEffects.toolLabels.push('已派单给后台编报 Agent');
      const spec: ExploreTaskCreate = {
        topicSummary: input.topicSummary,
        topics: input.topics,
        durationMinutes: 5,
        issueType: input.issueType ?? 'auto',
        minItems: 1,
        maxItems: input.maxItems ?? 7,
        ...(input.preferredThemeId ? { preferredThemeId: input.preferredThemeId } : {}),
        language: input.language ?? deps.defaultLanguage,
        ...(input.recurrence ? { recurrence: input.recurrence } : {}),
      };
      const task = await deps.onHandoffEditorialTask(spec);
      sideEffects.launchedTask = task;
      return {
        ok: true,
        taskId: task.id,
        topicSummary: task.topicSummary,
        status: task.status,
        summary: `后台编报任务已启动（${task.topicSummary}）`,
      };
    },
  });

  return registry;
}
