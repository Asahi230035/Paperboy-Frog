import type {
  ChatTurnInput,
  ChatTurnOutput,
  EditorialLanguage,
  EditorialThemeId,
  ExploreTaskCreate,
  IssueType,
  QuickReply,
} from '@shared/types';
import type { PersonaConfig } from '../persona/loader';

type DialogueState = ChatTurnOutput['dialogueState'];

export interface DialogueDraft {
  state: DialogueState;
  topics: string[];
  recurrence?: string;
  issueType?: IssueType;
  preferredThemeId?: EditorialThemeId;
  maxItems?: number;
  language?: EditorialLanguage;
}

export interface DialogueTurnHandlingResult {
  output: ChatTurnOutput;
  confirmedTaskSpec?: ExploreTaskCreate;
}

const TOPIC_QUICK_REPLIES: QuickReply[] = [
  { id: 'topic_tech', label: '科技与开源', value: '科技与开源', icon: 'topic_tech' },
  { id: 'topic_game', label: '游戏与动漫', value: '独立游戏与动漫', icon: 'topic_game' },
  { id: 'topic_design', label: '设计与创意', value: '设计与创意网站', icon: 'topic_design' },
  { id: 'topic_surprise', label: '随缘寻宝', value: '随缘寻宝', icon: 'topic_surprise' },
];

const FORMAT_QUICK_REPLIES: QuickReply[] = [
  {
    id: 'fmt_newspaper',
    label: '经典晨报',
    value: '做成经典晨报',
    icon: 'format_newspaper',
  },
  { id: 'fmt_zine', label: '青蛙画报', value: '做成青蛙画报', icon: 'format_zine' },
  {
    id: 'fmt_anime_zine',
    label: '连环蛙刊',
    value: '做成连环蛙刊',
    icon: 'format_zine',
  },
  { id: 'fmt_auto', label: '自动选版式', value: '由小青蛙按内容决定', icon: 'format_auto' },
];

const COUNT_QUICK_REPLIES: QuickReply[] = [
  { id: 'count_1', label: '单篇精读 · 1 条', value: '收录1条', icon: 'format_newspaper' },
  { id: 'count_4', label: '轻量 · 4 条', value: '收录4条', icon: 'format_newspaper' },
  { id: 'count_7', label: '标准 · 7 条', value: '收录7条', icon: 'format_zine' },
  { id: 'count_12', label: '长刊 · 12 条', value: '收录12条', icon: 'format_auto' },
];

function buildConfirmQuickReplies(effectiveLanguage: EditorialLanguage): QuickReply[] {
  return [
    { id: 'confirm_go', label: '立即开始采编', value: '确认出发', icon: 'send_plane' },
    effectiveLanguage === 'en'
      ? { id: 'lang_zh', label: '切回中文版', value: '改用中文版', icon: 'format_auto' }
      : { id: 'lang_en', label: '改用英文版 (EN)', value: '改用英文版', icon: 'format_auto' },
    { id: 'confirm_reset', label: '重选方向', value: '重新选一下', icon: 'topic_surprise' },
  ];
}

export interface ExtractedSlots {
  topics: string[];
  recurrence?: string;
  issueType?: IssueType;
  preferredThemeId?: EditorialThemeId;
  maxItems?: number;
  language?: EditorialLanguage;
  isConfirm?: boolean;
  isReset?: boolean;
}

/**
 * Extracts structured task slots (topics, format, item count, language, confirmation)
 * from both quick-reply selections and natural Chinese/English free-text input.
 */
export function extractDialogueSlots(text: string, quickReplyId?: string): ExtractedSlots {
  const normalized = text.trim();
  const lower = normalized.toLowerCase();
  const result: ExtractedSlots = { topics: [] };

  // Confirmation / reset intent
  if (
    quickReplyId === 'confirm_go' ||
    /^(好|好呀|好的|确认|出发|可以|行|没问题|ok|yes|go)/i.test(normalized)
  ) {
    result.isConfirm = true;
  }
  if (quickReplyId === 'confirm_reset' || /(重新|换个|重选|算了|取消|reset)/i.test(normalized)) {
    result.isReset = true;
  }

  // Optional daily recurrence only when explicitly typed by user
  if (/(每天|每日|按天|定期|daily)/i.test(normalized)) {
    result.recurrence = 'daily';
  }

  // Format (newspaper vs magazine vs anime_zine vs auto)
  if (
    quickReplyId === 'fmt_anime_zine' ||
    /(漫画风|漫风|蛙刊|连环蛙刊|漫画蛙刊|二次元刊|潮漫|anime.?zine)/i.test(lower)
  ) {
    result.issueType = 'magazine';
    result.preferredThemeId = 'anime_zine';
  } else if (
    quickReplyId === 'fmt_newspaper' ||
    /(报纸|晨报|快讯|newspaper|broadsheet)/i.test(lower)
  ) {
    result.issueType = 'newspaper';
    result.preferredThemeId = 'classic_newspaper';
  } else if (quickReplyId === 'fmt_zine' || /(杂志|刊物|特刊|画报|zine|magazine)/i.test(lower)) {
    result.issueType = 'magazine';
    result.preferredThemeId = 'frog_zine';
  } else if (quickReplyId === 'fmt_auto' || /(随便|都可以|你决定|看着办|自动|auto)/i.test(lower)) {
    result.issueType = 'auto';
  }

  // Language preference (Chinese vs English PDF output)
  if (
    quickReplyId === 'lang_en' ||
    /(英文版|用英文|改成英文|改用英文|英文|英语|english|\bin en\b)/i.test(lower)
  ) {
    result.language = 'en';
  } else if (
    quickReplyId === 'lang_zh' ||
    /(中文版|用中文|改成中文|改用中文|切回中文|中文|汉语|chinese|\bin zh\b)/i.test(lower)
  ) {
    result.language = 'zh';
  }

  // Exact target items count (user controls 1..20 freely, zero forced minimum floor)
  if (quickReplyId === 'count_1') {
    result.maxItems = 1;
  } else if (quickReplyId === 'count_4') {
    result.maxItems = 4;
  } else if (quickReplyId === 'count_7') {
    result.maxItems = 7;
  } else if (quickReplyId === 'count_12') {
    result.maxItems = 12;
  } else if (quickReplyId === 'count_16') {
    result.maxItems = 16;
  } else {
    const countMatch = normalized.match(
      /(?:最多|上限|来|要|只要|只要返回|返回|收录|整理|挑|选)?\s*(\d{1,2})\s*(?:条|篇|个|则|items?|articles?)/i,
    );
    if (countMatch) {
      result.maxItems = Math.max(1, Math.min(20, Number(countMatch[1])));
    } else if (/^\d{1,2}$/.test(normalized)) {
      result.maxItems = Math.max(1, Math.min(20, Number(normalized)));
    }
  }

  // Strip explicit format, count, duration & language phrasing before topic detection
  const topicText = normalized.replace(
    /(?:做成|排成|出一份|做一份|改用|改成|切回|用|最多收录|最多|上限|只要返回|只要|返回|收录|只要|来|要)?\s*(?:\d{1,2}\s*(?:条|篇|个|则|分钟|小时|items?|articles?)|漫画风蛙刊|连环蛙刊|漫画蛙刊|漫画风|漫风|蛙刊|二次元刊|潮漫|经典晨报|经典报纸|青蛙画报|青蛙杂志|英文版|中文版|英文|英语|中文|汉语|english|chinese)/gi,
    ' ',
  );

  // Topic keywords & free-text topic detection
  const knownTopics: Array<[RegExp, string]> = [
    [/(科技|开源|github|编程|代码|ai|人工智能|大模型|rust|typescript|论文|arxiv)/i, '科技与开源'],
    [/(独立游戏|游戏|steam|像素游戏|任天堂|switch|game)/i, '独立游戏'],
    [/(动漫|番剧|新番|二次元|动画|漫画|bangumi|anime)/i, '动漫与新番'],
    [/(设计|创意|美学|字体|排版|插画|摄影|手账|design)/i, '设计与创意'],
    [/(随缘|寻宝|惊喜|冷门|有趣)/i, '随缘寻宝'],
  ];

  for (const [pattern, label] of knownTopics) {
    if (pattern.test(topicText) && !result.topics.includes(label)) {
      result.topics.push(label);
    }
  }

  // Preserve the user's exact custom topic phrasing when they type a specific free-text query
  // (e.g. "AI Agent 框架评测" or "手冲咖啡器具") instead of flattening it into a broad preset bucket.
  const isNonTopicControl =
    result.isConfirm ||
    result.isReset ||
    quickReplyId?.startsWith('fmt_') ||
    quickReplyId?.startsWith('count_') ||
    quickReplyId?.startsWith('lang_') ||
    quickReplyId?.startsWith('topic_');

  if (!isNonTopicControl && normalized.length >= 2) {
    const stripped = topicText
      .replace(
        /(帮我|请你|请|想看|我想看|想了解|查一下|查查|搜一下|搜搜|搜索|逛一逛|逛|找找|看看|出一份|做一份|做成|报纸|杂志|画报|晨报|分钟|小时|半天|每天|快速|的|一下|关于)/g,
        ' ',
      )
      .replace(/[，,。！？!?;；、\s]+/g, ' ')
      .trim();

    if (result.topics.length === 0) {
      const cleanedCustom = stripped.replace(/\b\d+\b/g, '').trim();
      if (cleanedCustom.length >= 2) {
        result.topics.push(cleanedCustom.slice(0, 60));
      }
    } else if (result.topics.length === 1 && stripped.length >= 2) {
      // Check if user's free text is meaningfully more specific than the broad preset label
      const broadLabel = result.topics[0]!;
      const residual = stripped
        .replace(
          /(科技与开源|科技|开源|独立游戏|游戏|动漫与新番|动漫|新番|设计与创意|设计|创意|随缘寻宝|随缘|寻宝|项目|资讯|新闻|消息|动态|最新)/g,
          '',
        )
        .trim();
      if (stripped !== broadLabel && residual.length >= 2) {
        result.topics = [stripped.slice(0, 60)];
      }
    }
  }

  return result;
}

function formatIssueTypeLabel(issueType: IssueType, preferredThemeId?: EditorialThemeId): string {
  if (preferredThemeId === 'anime_zine') return '连环蛙刊《FROG! 蛙刊》';
  if (issueType === 'newspaper') return '经典晨报《THE FROG POST》';
  if (issueType === 'magazine') return '青蛙画报《FROG ZINE》';
  return '由小青蛙按内容自动选版式';
}

/**
 * Direct 3-step guided dialogue state machine with zero hollow duration steps:
 * Flow: IDLE -> GUIDING_TOPIC -> GUIDING_FORMAT -> GUIDING_COUNT -> CONFIRMING -> ACTIVE
 */
export class DialogueManager {
  private readonly sessions = new Map<string, DialogueDraft>();

  getDraft(sessionId = 'default'): DialogueDraft {
    let draft = this.sessions.get(sessionId);
    if (!draft) {
      draft = { state: 'IDLE', topics: [] };
      this.sessions.set(sessionId, draft);
    }
    return draft;
  }

  resetSession(sessionId = 'default'): void {
    this.sessions.set(sessionId, { state: 'IDLE', topics: [] });
  }

  handleTurn(
    input: ChatTurnInput,
    persona: PersonaConfig,
    defaultLanguage: EditorialLanguage = 'zh',
  ): DialogueTurnHandlingResult {
    const draft = this.getDraft(input.sessionId);
    const extracted = extractDialogueSlots(input.text, input.quickReplyId);

    if (extracted.isReset) {
      this.resetSession(input.sessionId);
      return {
        output: {
          sessionId: input.sessionId,
          replyText: persona.onboarding_style.greeting,
          dialogueState: 'GUIDING_TOPIC',
          quickReplies: TOPIC_QUICK_REPLIES,
        },
      };
    }

    // Merge newly extracted slots into draft
    if (extracted.topics.length > 0) {
      for (const topic of extracted.topics) {
        if (!draft.topics.includes(topic)) {
          draft.topics.push(topic);
        }
      }
    }
    if (extracted.recurrence !== undefined) {
      draft.recurrence = extracted.recurrence;
    }
    if (extracted.issueType !== undefined) {
      draft.issueType = extracted.issueType;
      draft.preferredThemeId = extracted.preferredThemeId;
    }
    if (extracted.maxItems !== undefined) {
      draft.maxItems = extracted.maxItems;
    }
    if (extracted.language !== undefined) {
      draft.language = extracted.language;
    }

    const effectiveLanguage: EditorialLanguage = draft.language ?? defaultLanguage;

    // If waiting for confirmation and user confirmed -> launch task immediately!
    if (draft.state === 'CONFIRMING' && extracted.isConfirm) {
      const taskSpec: ExploreTaskCreate = {
        topicSummary: draft.topics.join(' × '),
        topics: [...draft.topics],
        durationMinutes: 5,
        recurrence: draft.recurrence,
        issueType: draft.issueType ?? 'auto',
        minItems: 1,
        maxItems: draft.maxItems ?? 7,
        ...(draft.preferredThemeId ? { preferredThemeId: draft.preferredThemeId } : {}),
        ...(draft.language ? { language: draft.language } : {}),
      };
      this.resetSession(input.sessionId);
      return {
        confirmedTaskSpec: taskSpec,
        output: {
          sessionId: input.sessionId,
          replyText: persona.onboarding_style.depart_ack,
          dialogueState: 'ACTIVE',
          quickReplies: [],
          autoCloseMs: 4800,
        },
      };
    }

    // Determine next missing slot (automatically skipping already filled slots)
    if (draft.topics.length === 0) {
      draft.state = 'GUIDING_TOPIC';
      return {
        output: {
          sessionId: input.sessionId,
          replyText: persona.onboarding_style.greeting,
          dialogueState: 'GUIDING_TOPIC',
          quickReplies: TOPIC_QUICK_REPLIES,
        },
      };
    }

    if (draft.issueType === undefined) {
      draft.state = 'GUIDING_FORMAT';
      return {
        output: {
          sessionId: input.sessionId,
          replyText: `${persona.onboarding_style.ask_format}（方向：${draft.topics.join('、')}）`,
          dialogueState: 'GUIDING_FORMAT',
          quickReplies: FORMAT_QUICK_REPLIES,
        },
      };
    }

    if (draft.maxItems === undefined) {
      draft.state = 'GUIDING_COUNT';
      return {
        output: {
          sessionId: input.sessionId,
          replyText:
            persona.onboarding_style.ask_count ??
            '这期想收录几条内容？（可直接输入 1–20 之间的任意数字）',
          dialogueState: 'GUIDING_COUNT',
          quickReplies: COUNT_QUICK_REPLIES,
        },
      };
    }

    // All slots filled -> move to CONFIRMING
    draft.state = 'CONFIRMING';
    const langLabel = effectiveLanguage === 'en' ? 'English 英文版' : '中文版';
    const confirmPrefix = persona.onboarding_style.confirm_prefix ?? '核对一下本期采编单：';
    const dailyNote = draft.recurrence === 'daily' ? '，并设为每日自动更新' : '';
    const summary = `${confirmPrefix}采编「${draft.topics.join(' × ')}」，目标收录 ${draft.maxItems} 条，排成${formatIssueTypeLabel(draft.issueType, draft.preferredThemeId)}（${langLabel}）${dailyNote}。现在立即开始吗？`;
    return {
      output: {
        sessionId: input.sessionId,
        replyText: summary,
        dialogueState: 'CONFIRMING',
        quickReplies: buildConfirmQuickReplies(effectiveLanguage),
      },
    };
  }
}
