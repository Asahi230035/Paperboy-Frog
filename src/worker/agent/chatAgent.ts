import type {
  ChatMode,
  ChatTurnInput,
  ChatTurnOutput,
  EditionSummary,
  EditorialLanguage,
  ExploreTask,
  ExploreTaskCreate,
  QuickReply,
} from '@shared/types';
import type { ConnectorRegistry } from '../connectors/registry';
import type { DialogueManager } from '../dialogue/dialogueManager';
import type { LlmChatMessage, UnifiedLlmClient } from '../llm/client';
import type { MemoryService } from '../memory/memoryService';
import type { PersonaConfig, PersonaManager } from '../persona/loader';
import { buildChatToolRegistry, type ChatTurnSideEffects } from './chatTools';
import { runReActAgent } from './reactRunner';

export interface FrogChatAgentDeps {
  dialogueManager: DialogueManager;
  memoryService: MemoryService;
  personaManager: PersonaManager;
  connectorRegistry: ConnectorRegistry;
  listRecentEditions: () => Promise<EditionSummary[]>;
  listRecentTasks: () => Promise<ExploreTask[]>;
  launchEditorialTask: (spec: ExploreTaskCreate) => Promise<ExploreTask>;
}

const MAX_HISTORY_MESSAGES = 12;

const CHAT_SUGGESTION_CHIPS: QuickReply[] = [
  {
    id: 'chat_mem',
    label: '看看我的偏好',
    value: '我现在在小本本里记了哪些偏好？',
    icon: 'topic_design',
  },
  {
    id: 'chat_editions',
    label: '查查往期报刊',
    value: '帮我看看最近出了哪些报刊和进度',
    icon: 'format_newspaper',
  },
];

/**
 * Foreground Chat-Mode Frog Agent:
 * - In `chat` mode: lively frog-persona conversation + lightweight tool calling
 *   (memory read/write, quick search, read URL, check editions/tasks, soft-boundary handoff).
 * - In `editorial` mode: fast chip handling via DialogueManager + natural-language one-shot
 *   brief commissioning via LLM tool handoff when configured.
 * - Gracefully degrades to deterministic DialogueManager when no LLM API key is configured.
 */
export class FrogChatAgent {
  private readonly deps: FrogChatAgentDeps;
  private readonly histories = new Map<string, LlmChatMessage[]>();

  constructor(deps: FrogChatAgentDeps) {
    this.deps = deps;
  }

  resetSession(sessionId = 'default'): void {
    this.histories.delete(sessionId);
    this.deps.dialogueManager.resetSession(sessionId);
  }

  async handleTurn(
    input: ChatTurnInput,
    persona: PersonaConfig,
    llmClient: UnifiedLlmClient | null,
    defaultLanguage: EditorialLanguage = 'zh',
  ): Promise<ChatTurnOutput> {
    const mode: ChatMode = input.mode ?? 'editorial';

    // 1. Structured quick-reply buttons or unconfigured LLM in editorial mode -> instant deterministic DialogueManager
    const isGuidedChip =
      Boolean(input.quickReplyId) &&
      /^(topic_|fmt_|count_|confirm_|lang_)/.test(input.quickReplyId ?? '');

    if (mode === 'editorial' && (isGuidedChip || !llmClient?.isConfigured())) {
      const handled = this.deps.dialogueManager.handleTurn(input, persona, defaultLanguage);
      let launchedTaskId: string | undefined;
      if (handled.confirmedTaskSpec) {
        const task = await this.deps.launchEditorialTask(handled.confirmedTaskSpec);
        launchedTaskId = task.id;
      }
      return {
        ...handled.output,
        mode: 'editorial',
        ...(launchedTaskId ? { launchedTaskId } : {}),
      };
    }

    // 2. Offline graceful fallback for chat mode when LLM API key is not configured
    if (!llmClient?.isConfigured()) {
      return this.handleOfflineChatFallback(input, persona);
    }

    // 3. LLM-powered Lightweight Frog ReAct Agent
    const historyKey = `${input.sessionId}:${mode}`;
    const prevHistory = this.histories.get(historyKey) ?? [];
    const sideEffects: ChatTurnSideEffects = { toolLabels: [] };

    const toolRegistry = buildChatToolRegistry(
      {
        memoryService: this.deps.memoryService,
        connectorRegistry: this.deps.connectorRegistry,
        defaultLanguage,
        listRecentEditions: this.deps.listRecentEditions,
        listRecentTasks: this.deps.listRecentTasks,
        onHandoffEditorialTask: this.deps.launchEditorialTask,
      },
      sideEffects,
    );

    const memories = await this.deps.memoryService.listActive();
    const systemPrompt = this.buildSystemPrompt(persona, mode, defaultLanguage, memories);
    const initialMessages: LlmChatMessage[] = [
      ...prevHistory.slice(-MAX_HISTORY_MESSAGES),
      { role: 'user', content: input.text },
    ];

    try {
      const run = await runReActAgent({
        llm: llmClient,
        systemPrompt,
        initialMessages,
        registry: toolRegistry,
        tier: 'fast',
        maxSteps: 4,
        maxTokensPerCall: 1100,
        temperature: 0.65,
      });

      const replyText =
        run.finalText.trim() ||
        (sideEffects.launchedTask
          ? persona.onboarding_style.depart_ack
          : '呱，我刚刚走神看窗外云朵了，再跟我说一遍好不好？');

      // Keep compact conversational history (user + final assistant text) so follow-up turns stay lightweight
      const nextHistory: LlmChatMessage[] = [
        ...prevHistory,
        { role: 'user' as const, content: input.text },
        { role: 'assistant' as const, content: replyText },
      ].slice(-MAX_HISTORY_MESSAGES);
      this.histories.set(historyKey, nextHistory);

      const quickReplies: QuickReply[] = sideEffects.launchedTask
        ? []
        : mode === 'chat'
          ? []
          : [
              {
                id: 'topic_tech',
                label: '科技与开源',
                value: '想看科技与开源',
                icon: 'topic_tech',
              },
              {
                id: 'topic_game',
                label: '游戏与动漫',
                value: '独立游戏与动漫',
                icon: 'topic_game',
              },
              {
                id: 'topic_design',
                label: '设计与创意',
                value: '设计与创意',
                icon: 'topic_design',
              },
              {
                id: 'topic_surprise',
                label: '随缘寻宝',
                value: '随缘寻宝',
                icon: 'topic_surprise',
              },
            ];

      return {
        sessionId: input.sessionId,
        mode,
        replyText,
        dialogueState: sideEffects.launchedTask ? 'ACTIVE' : 'CHATTING',
        quickReplies,
        ...(sideEffects.toolLabels.length > 0 ? { toolActivities: sideEffects.toolLabels } : {}),
        ...(sideEffects.launchedTask ? { launchedTaskId: sideEffects.launchedTask.id } : {}),
      };
    } catch (error) {
      console.warn('[FrogChatAgent] LLM turn failed, falling back:', error);
      if (mode === 'editorial') {
        const handled = this.deps.dialogueManager.handleTurn(input, persona, defaultLanguage);
        let launchedTaskId: string | undefined;
        if (handled.confirmedTaskSpec) {
          const task = await this.deps.launchEditorialTask(handled.confirmedTaskSpec);
          launchedTaskId = task.id;
        }
        return {
          ...handled.output,
          mode: 'editorial',
          ...(launchedTaskId ? { launchedTaskId } : {}),
        };
      }
      return {
        sessionId: input.sessionId,
        mode: 'chat',
        replyText: `呱…刚刚脑瓜信号卡了一下（${error instanceof Error ? error.message.slice(0, 60) : '网络异常'}），稍后再跟我聊聊吧。`,
        dialogueState: 'CHATTING',
        quickReplies: CHAT_SUGGESTION_CHIPS,
      };
    }
  }

  private buildSystemPrompt(
    persona: PersonaConfig,
    mode: ChatMode,
    defaultLanguage: EditorialLanguage,
    memories: readonly { category: string; content: string }[],
  ): string {
    const base = this.deps.personaManager.buildDialogueSystemPrompt(persona);
    const memSnippet =
      memories.length > 0
        ? memories
            .slice(0, 8)
            .map((m) => `- [${m.category}] ${m.content}`)
            .join('\n')
        : '（暂无已保存偏好）';

    if (mode === 'chat') {
      return [
        base,
        '当前模式：【桌角闲聊模式】',
        '交互原则：',
        '1. 用鲜活、简短（通常 1–4 句）的青蛙送报员口吻自然聊天，像桌角的小伙伴一样有温度、有画面感。',
        '2. 可以按需调用轻量工具：查/记/删记忆偏好（memory_list / memory_save / memory_delete）、快搜近况（quick_search）、速读用户贴的链接（read_webpage）、查往期报刊与任务进度（list_recent_editions）。',
        '3. 软边界移交：如果用户在闲聊里明确提出“帮我做一份/出一期关于 XX 的报纸或杂志”，不要生硬拒绝，直接调用 `handoff_editorial_task` 把任务派给后台编辑部异步去跑，然后轻松告诉用户“已经交给编辑部去忙啦，咱们照常聊”。如果只是随口问个问题，不要自作主张发编报任务。',
        `4. 默认出刊语言偏好：${defaultLanguage === 'en' ? 'English (en)' : '简体中文 (zh)'}。`,
        `当前记忆小本本：\n${memSnippet}`,
      ].join('\n\n');
    }

    return [
      base,
      '当前模式：【报刊采编派单模式】',
      '交互原则：',
      '1. 用户在这里主要是想定制一期报纸或杂志。如果用户一句话已经说清了主题（哪怕没说版式或条数），你可以直接给合理默认（issueType="auto"、maxItems=7、language=默认语言）并调用 `handoff_editorial_task` 立刻拉起后台自主编报 Agent，无需像表单一样机械盘问 3 轮！',
      '2. 只有当用户完全没说想看什么方向时，才用青蛙口吻简短问一句想逛哪片领域。',
      '3. 如果用户想顺便查往期报刊、改偏好记忆，也可以直接调用对应工具处理。',
      `4. 默认出刊语言偏好：${defaultLanguage === 'en' ? 'English (en)' : '简体中文 (zh)'}。`,
      `当前记忆小本本：\n${memSnippet}`,
    ].join('\n\n');
  }

  private async handleOfflineChatFallback(
    input: ChatTurnInput,
    persona: PersonaConfig,
  ): Promise<ChatTurnOutput> {
    const text = input.text.trim();
    if (/(偏好|记忆|小本本)/i.test(text)) {
      const items = await this.deps.memoryService.listActive();
      const summary =
        items.length > 0
          ? items
              .slice(0, 5)
              .map((m) => `「${m.content}」`)
              .join('、')
          : '现在小本本还是空着的呢';
      return {
        sessionId: input.sessionId,
        mode: 'chat',
        replyText: `呱，我翻了下小本本：${summary}。配好大模型 API Key 后，还能跟我自由聊天和随时改偏好哦！`,
        dialogueState: 'CHATTING',
        quickReplies: CHAT_SUGGESTION_CHIPS,
        toolActivities: ['查阅记忆小本本'],
      };
    }

    if (/(往期|报刊|进度|最近)/i.test(text)) {
      const editions = await this.deps.listRecentEditions();
      const latest = editions[0];
      return {
        sessionId: input.sessionId,
        mode: 'chat',
        replyText: latest
          ? `呱，最近一期是第 ${latest.issueNo} 期《${latest.title}》（状态：${latest.status}），总共存着 ${editions.length} 期报刊。`
          : '呱，报袋里还没有历史报刊，切到「编报」让我出去采风一趟吧！',
        dialogueState: 'CHATTING',
        quickReplies: CHAT_SUGGESTION_CHIPS,
        toolActivities: ['查看刊物与进度'],
      };
    }

    return {
      sessionId: input.sessionId,
      mode: 'chat',
      replyText: `${persona.onboarding_style.greeting.slice(0, 38)}…（当前未配置大模型 API Key，点右上角手账配好模型就能跟我自由闲聊和调用工具啦，也可以先切到「编报」用离线模式出刊！）`,
      dialogueState: 'CHATTING',
      quickReplies: CHAT_SUGGESTION_CHIPS,
    };
  }
}
