import type { LlmProvider, SearchProvider } from './types';

export interface LlmProviderPreset {
  id: string;
  label: string;
  group: 'international' | 'china' | 'local';
  provider: LlmProvider;
  baseUrl: string;
  defaultModel: string;
  defaultFastModel: string;
  modelSuggestions: string[];
  recommendedSearchProvider: SearchProvider;
  requiresApiKey: boolean;
  hint: string;
}

export const LLM_PROVIDER_PRESETS: readonly LlmProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    group: 'international',
    provider: 'openai-compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    defaultFastModel: 'gpt-4.1-mini',
    modelSuggestions: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini', 'o4-mini'],
    recommendedSearchProvider: 'tavily',
    requiresApiKey: true,
    hint: '官方 OpenAI 接口，稳定支持严格 JSON 模式。',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    group: 'international',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-pro',
    defaultFastModel: 'gemini-2.5-flash',
    modelSuggestions: ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'],
    recommendedSearchProvider: 'llm-native',
    requiresApiKey: true,
    hint: '原生支持 Google Search Grounding 联网探索，长文总结性价比极高。',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    group: 'international',
    provider: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    defaultFastModel: 'claude-3-5-haiku-latest',
    modelSuggestions: [
      'claude-sonnet-4-20250514',
      'claude-3-7-sonnet-latest',
      'claude-3-5-haiku-latest',
    ],
    recommendedSearchProvider: 'tavily',
    requiresApiKey: true,
    hint: '中文与英文杂志文风细腻，适合长篇编辑策划。',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter（多模型聚合）',
    group: 'international',
    provider: 'openai-compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4',
    defaultFastModel: 'google/gemini-2.5-flash',
    modelSuggestions: [
      'anthropic/claude-sonnet-4',
      'openai/gpt-4.1',
      'google/gemini-2.5-pro',
      'google/gemini-2.5-flash',
      'deepseek/deepseek-chat-v3-0324',
    ],
    recommendedSearchProvider: 'tavily',
    requiresApiKey: true,
    hint: '一个 Key 自由切换全球主流模型。',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek（深度求索）',
    group: 'china',
    provider: 'openai-compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    defaultFastModel: 'deepseek-chat',
    modelSuggestions: ['deepseek-chat', 'deepseek-reasoner'],
    recommendedSearchProvider: 'none',
    requiresApiKey: true,
    hint: '国内直连低延迟，中文深度撰写表现出色且成本极低。',
  },
  {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    group: 'china',
    provider: 'openai-compatible',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
    defaultFastModel: 'Qwen/Qwen2.5-72B-Instruct',
    modelSuggestions: [
      'deepseek-ai/DeepSeek-V3',
      'deepseek-ai/DeepSeek-R1',
      'Qwen/Qwen2.5-72B-Instruct',
      'THUDM/GLM-4-9B-0414',
    ],
    recommendedSearchProvider: 'none',
    requiresApiKey: true,
    hint: '国内聚合开源大模型，支持 DeepSeek / Qwen 等多款模型。',
  },
  {
    id: 'zhipu',
    label: '智谱 GLM（BigModel）',
    group: 'china',
    provider: 'openai-compatible',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
    defaultFastModel: 'glm-4-flash',
    modelSuggestions: ['glm-4-plus', 'glm-4-air', 'glm-4-flash'],
    recommendedSearchProvider: 'none',
    requiresApiKey: true,
    hint: '国内直连，glm-4-flash 可用作免费/低成本快筛模型。',
  },
  {
    id: 'moonshot',
    label: 'Moonshot Kimi',
    group: 'china',
    provider: 'openai-compatible',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-32k',
    defaultFastModel: 'moonshot-v1-8k',
    modelSuggestions: ['moonshot-v1-32k', 'moonshot-v1-128k', 'moonshot-v1-8k', 'kimi-latest'],
    recommendedSearchProvider: 'none',
    requiresApiKey: true,
    hint: '长上下文中文阅读理解能力强，适合处理多篇长文素材。',
  },
  {
    id: 'qwen',
    label: '阿里云百炼（通义千问 Qwen）',
    group: 'china',
    provider: 'openai-compatible',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    defaultFastModel: 'qwen-turbo',
    modelSuggestions: ['qwen-max', 'qwen-plus', 'qwen-turbo', 'qwen-long'],
    recommendedSearchProvider: 'none',
    requiresApiKey: true,
    hint: '阿里云 DashScope OpenAI 兼容端点，国内访问稳定。',
  },
  {
    id: 'ollama',
    label: 'Ollama（本地免费）',
    group: 'local',
    provider: 'openai-compatible',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:14b',
    defaultFastModel: 'qwen2.5:7b',
    modelSuggestions: ['qwen2.5:14b', 'qwen2.5:7b', 'llama3.1:8b', 'deepseek-r1:14b'],
    recommendedSearchProvider: 'none',
    requiresApiKey: false,
    hint: '完全本地离线推理，无需填写 API Key，请先启动本机 Ollama 服务。',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio（本地免费）',
    group: 'local',
    provider: 'openai-compatible',
    baseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    defaultFastModel: '',
    modelSuggestions: ['local-model'],
    recommendedSearchProvider: 'none',
    requiresApiKey: false,
    hint: '连接本机 LM Studio Local Server，无需填写 API Key。',
  },
];

export function isLocalLlmEndpoint(baseUrl: string): boolean {
  const trimmed = baseUrl.trim().toLowerCase();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1'
    );
  } catch {
    return false;
  }
}

export function findPresetById(id: string): LlmProviderPreset | undefined {
  return LLM_PROVIDER_PRESETS.find((preset) => preset.id === id);
}
