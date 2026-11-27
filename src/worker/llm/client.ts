import OpenAI from 'openai';
import type { ChatCompletionTool } from 'openai/resources/chat/completions';
import type { z } from 'zod';
import { isLocalLlmEndpoint } from '@shared/llmPresets';
import type { LlmConfig, LlmTestResult } from '@shared/types';
import {
  extractJsonBlock,
  isPlainRecord,
  postJsonWithTimeout,
  repairCommonJsonIssues,
  safeParseToolArgs,
  stripUnsupportedGeminiSchemaKeys,
  toAnthropicMessages,
  toGeminiContents,
  toOpenAiMessages,
} from './protocolHelpers';

export { extractJsonBlock, repairCommonJsonIssues };

export interface LlmTextRequest {
  systemPrompt: string;
  userPrompt: string;
  tier?: 'fast' | 'strong';
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
}

export interface LlmTextResponse {
  text: string;
  tokensUsed: number;
  model: string;
}

export interface WebSearchCandidate {
  title: string;
  url: string;
  snippet?: string;
}

export interface LlmToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  rawArguments?: string;
}

export type LlmChatMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content?: string | null; toolCalls?: LlmToolCall[] }
  | { role: 'tool'; toolCallId: string; toolName: string; content: string };

export interface LlmToolRequest {
  systemPrompt: string;
  messages: readonly LlmChatMessage[];
  tools: readonly LlmToolDefinition[];
  tier?: 'fast' | 'strong';
  maxTokens?: number;
  temperature?: number;
  toolChoice?: 'auto' | 'none' | 'required';
}

export interface LlmToolResponse {
  content: string;
  toolCalls: LlmToolCall[];
  tokensUsed: number;
  model: string;
  usedJsonFallback?: boolean;
}

export class UnifiedLlmClient {
  private readonly config: LlmConfig;
  private readonly apiKey: string | null;

  constructor(config: LlmConfig, apiKey: string | null) {
    this.config = config;
    this.apiKey = apiKey;
  }

  isConfigured(): boolean {
    if (this.apiKey && this.apiKey.trim().length > 0) return true;
    return this.config.provider === 'openai-compatible' && isLocalLlmEndpoint(this.config.baseUrl);
  }

  private getEffectiveApiKey(): string {
    if (this.apiKey && this.apiKey.trim().length > 0) return this.apiKey.trim();
    if (this.config.provider === 'openai-compatible' && isLocalLlmEndpoint(this.config.baseUrl)) {
      return 'local-no-key-required';
    }
    throw new Error('LLM API key is not configured');
  }

  resolveModel(tier: 'fast' | 'strong' = 'strong'): string {
    if (tier === 'fast' && this.config.fastModel.trim().length > 0) {
      return this.config.fastModel.trim();
    }
    return this.config.model.trim() || 'gpt-4o-mini';
  }

  private resolveTimeoutMs(req: { tier?: 'fast' | 'strong'; maxTokens?: number }): number {
    const configured = this.config.timeoutMs ?? 45_000;
    return (req.maxTokens ?? 0) >= 4000 || req.tier === 'strong'
      ? Math.max(configured, 90_000)
      : configured;
  }

  private createOpenAiClient(req: { tier?: 'fast' | 'strong'; maxTokens?: number }): OpenAI {
    return new OpenAI({
      apiKey: this.getEffectiveApiKey(),
      baseURL: this.config.baseUrl.trim() || undefined,
      timeout: this.resolveTimeoutMs(req),
    });
  }

  async testConnection(): Promise<LlmTestResult> {
    const started = Date.now();
    const model = this.resolveModel('strong');
    if (!this.isConfigured()) {
      return {
        ok: false,
        model,
        latencyMs: 0,
        message: '尚未配置 API Key（本地 Ollama / LM Studio 端点可免 Key）。',
      };
    }

    try {
      const res = await this.completeText({
        systemPrompt: 'Reply with OK only.',
        userPrompt: 'Ping',
        tier: 'strong',
        maxTokens: 16,
        temperature: 0,
      });
      return {
        ok: true,
        model: res.model,
        latencyMs: Math.max(1, Date.now() - started),
        message: `连接成功！模型 ${res.model} 响应正常。`,
      };
    } catch (error) {
      return {
        ok: false,
        model,
        latencyMs: Math.max(1, Date.now() - started),
        message: `连接失败：${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  async completeText(req: LlmTextRequest): Promise<LlmTextResponse> {
    this.getEffectiveApiKey();
    const model = this.resolveModel(req.tier ?? 'strong');
    if (this.config.provider === 'gemini') return this.completeGemini(model, req);
    if (this.config.provider === 'anthropic') return this.completeAnthropic(model, req);
    return this.completeOpenAiCompatible(model, req);
  }

  async completeJson<T>(
    req: LlmTextRequest,
    schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  ): Promise<{ data: T; tokensUsed: number; model: string }> {
    const res = await this.completeText({ ...req, jsonMode: true });
    const cleaned = repairCommonJsonIssues(extractJsonBlock(res.text));
    return {
      data: schema.parse(JSON.parse(cleaned)),
      tokensUsed: res.tokensUsed,
      model: res.model,
    };
  }

  async completeWithTools(req: LlmToolRequest): Promise<LlmToolResponse> {
    this.getEffectiveApiKey();
    const model = this.resolveModel(req.tier ?? 'strong');
    try {
      if (this.config.provider === 'gemini') return await this.completeGeminiWithTools(model, req);
      if (this.config.provider === 'anthropic') {
        return await this.completeAnthropicWithTools(model, req);
      }
      return await this.completeOpenAiWithTools(model, req);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (
        req.tools.length > 0 &&
        /(tool|function|unsupported|not supported|400|422|invalid_request)/i.test(msg)
      ) {
        return this.completeWithJsonToolFallback(req);
      }
      throw error;
    }
  }

  async nativeWebSearch(query: string, limit = 5): Promise<WebSearchCandidate[]> {
    if (!this.apiKey?.trim() || this.config.provider !== 'gemini') return [];

    const model = this.resolveModel('fast');
    const base = this.config.baseUrl.trim() || 'https://generativelanguage.googleapis.com/v1beta';
    const endpoint = `${base.replace(/\/$/, '')}/models/${encodeURIComponent(model)}:generateContent`;

    try {
      const payload = await postJsonWithTimeout<{
        candidates?: Array<{
          groundingMetadata?: {
            groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
          };
        }>;
      }>(
        endpoint,
        { 'x-goog-api-key': this.apiKey.trim() },
        {
          contents: [
            {
              parts: [
                {
                  text: `Find ${limit} high-quality recent web articles or projects about: ${query}. Return concise summaries with real URLs.`,
                },
              ],
            },
          ],
          tools: [{ google_search: {} }],
        },
        15_000,
        'Gemini Search',
      );

      const results: WebSearchCandidate[] = [];
      for (const chunk of payload.candidates?.[0]?.groundingMetadata?.groundingChunks ?? []) {
        const uri = chunk.web?.uri;
        if (uri && (uri.startsWith('https://') || uri.startsWith('http://'))) {
          results.push({ title: chunk.web?.title ?? uri, url: uri });
        }
        if (results.length >= limit) break;
      }
      return results;
    } catch {
      return [];
    }
  }

  private async completeOpenAiCompatible(
    model: string,
    req: LlmTextRequest,
  ): Promise<LlmTextResponse> {
    const client = this.createOpenAiClient(req);
    const basePayload = {
      model,
      temperature: req.temperature ?? this.config.temperature ?? 0.55,
      max_tokens: req.maxTokens ?? 2400,
      messages: [
        { role: 'system' as const, content: req.systemPrompt },
        { role: 'user' as const, content: req.userPrompt },
      ],
    };

    let completion;
    try {
      completion = await client.chat.completions.create({
        ...basePayload,
        response_format: req.jsonMode ? { type: 'json_object' } : undefined,
      });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      if (req.jsonMode && /(response_format|json_object|400|422|unsupported)/i.test(errMsg)) {
        completion = await client.chat.completions.create(basePayload);
      } else {
        throw error;
      }
    }

    const text = completion.choices[0]?.message?.content ?? '';
    const tokensUsed =
      completion.usage?.total_tokens ?? Math.ceil((req.userPrompt.length + text.length) / 3);
    return { text, tokensUsed, model };
  }

  private async completeOpenAiWithTools(
    model: string,
    req: LlmToolRequest,
  ): Promise<LlmToolResponse> {
    const client = this.createOpenAiClient(req);
    const openAiMessages = toOpenAiMessages(req.systemPrompt, req.messages);
    const openAiTools: ChatCompletionTool[] | undefined =
      req.tools.length > 0
        ? req.tools.map((t) => ({
            type: 'function' as const,
            function: { name: t.name, description: t.description, parameters: t.parameters },
          }))
        : undefined;

    const completion = await client.chat.completions.create({
      model,
      temperature: req.temperature ?? this.config.temperature ?? 0.55,
      max_tokens: req.maxTokens ?? 3200,
      messages: openAiMessages,
      ...(openAiTools ? { tools: openAiTools, tool_choice: req.toolChoice ?? 'auto' } : {}),
    });

    const firstChoice = completion.choices[0];
    const choiceMsg = firstChoice?.message;
    const hitLengthCap = firstChoice?.finish_reason === 'length';
    const content = choiceMsg?.content ?? '';
    const toolCalls: LlmToolCall[] = [];

    for (const tc of choiceMsg?.tool_calls ?? []) {
      if (tc.type !== 'function') continue;
      const rawArgs = tc.function.arguments || '{}';
      toolCalls.push({
        id: tc.id || `call_${toolCalls.length + 1}`,
        name: tc.function.name,
        arguments: safeParseToolArgs(rawArgs, hitLengthCap),
        rawArguments: rawArgs,
      });
    }

    const tokensUsed =
      completion.usage?.total_tokens ??
      Math.ceil((JSON.stringify(openAiMessages).length + content.length) / 3);
    return { content, toolCalls, tokensUsed, model };
  }

  private geminiEndpoint(model: string): string {
    const base = this.config.baseUrl.trim() || 'https://generativelanguage.googleapis.com/v1beta';
    return `${base.replace(/\/$/, '')}/models/${encodeURIComponent(model)}:generateContent`;
  }

  private async completeGemini(model: string, req: LlmTextRequest): Promise<LlmTextResponse> {
    const payload = await postJsonWithTimeout<{
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { totalTokenCount?: number };
    }>(
      this.geminiEndpoint(model),
      { 'x-goog-api-key': this.getEffectiveApiKey() },
      {
        systemInstruction: { parts: [{ text: req.systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
        generationConfig: {
          temperature: req.temperature ?? this.config.temperature ?? 0.55,
          maxOutputTokens: req.maxTokens ?? 2400,
          responseMimeType: req.jsonMode ? 'application/json' : 'text/plain',
        },
      },
      this.resolveTimeoutMs(req),
      'Gemini',
    );

    const text = payload.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const tokensUsed =
      payload.usageMetadata?.totalTokenCount ??
      Math.ceil((req.userPrompt.length + text.length) / 3);
    return { text, tokensUsed, model };
  }

  private async completeGeminiWithTools(
    model: string,
    req: LlmToolRequest,
  ): Promise<LlmToolResponse> {
    const contents = toGeminiContents(req.messages);
    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: req.systemPrompt }] },
      contents,
      generationConfig: {
        temperature: req.temperature ?? this.config.temperature ?? 0.55,
        maxOutputTokens: req.maxTokens ?? 3200,
      },
    };

    if (req.tools.length > 0 && req.toolChoice !== 'none') {
      body.tools = [
        {
          functionDeclarations: req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: stripUnsupportedGeminiSchemaKeys(t.parameters),
          })),
        },
      ];
      if (req.toolChoice === 'required') {
        body.toolConfig = { functionCallingConfig: { mode: 'ANY' } };
      }
    }

    const payload = await postJsonWithTimeout<{
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name?: string; args?: Record<string, unknown> };
          }>;
        };
      }>;
      usageMetadata?: { totalTokenCount?: number };
    }>(
      this.geminiEndpoint(model),
      { 'x-goog-api-key': this.getEffectiveApiKey() },
      body,
      this.resolveTimeoutMs(req),
      'Gemini',
    );

    const textChunks: string[] = [];
    const toolCalls: LlmToolCall[] = [];
    for (const part of payload.candidates?.[0]?.content?.parts ?? []) {
      if (typeof part.text === 'string' && part.text.length > 0) textChunks.push(part.text);
      if (part.functionCall?.name) {
        const args = isPlainRecord(part.functionCall.args) ? part.functionCall.args : {};
        toolCalls.push({
          id: `gemini_call_${Date.now()}_${toolCalls.length + 1}`,
          name: part.functionCall.name,
          arguments: args,
          rawArguments: JSON.stringify(args),
        });
      }
    }

    const content = textChunks.join('\n').trim();
    const tokensUsed =
      payload.usageMetadata?.totalTokenCount ??
      Math.ceil((JSON.stringify(contents).length + content.length) / 3);
    return { content, toolCalls, tokensUsed, model };
  }

  private anthropicEndpoint(): string {
    const base = this.config.baseUrl.trim() || 'https://api.anthropic.com/v1';
    return `${base.replace(/\/$/, '')}/messages`;
  }

  private anthropicHeaders(): Record<string, string> {
    return { 'x-api-key': this.getEffectiveApiKey(), 'anthropic-version': '2023-06-01' };
  }

  private async completeAnthropic(model: string, req: LlmTextRequest): Promise<LlmTextResponse> {
    const payload = await postJsonWithTimeout<{
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    }>(
      this.anthropicEndpoint(),
      this.anthropicHeaders(),
      {
        model,
        max_tokens: req.maxTokens ?? 2400,
        temperature: req.temperature ?? this.config.temperature ?? 0.55,
        system: req.systemPrompt,
        messages: [{ role: 'user', content: req.userPrompt }],
      },
      this.resolveTimeoutMs(req),
      'Anthropic',
    );

    const text = payload.content?.find((c) => c.type === 'text')?.text ?? '';
    const tokensUsed =
      (payload.usage?.input_tokens ?? 0) + (payload.usage?.output_tokens ?? 0) ||
      Math.ceil((req.userPrompt.length + text.length) / 3);
    return { text, tokensUsed, model };
  }

  private async completeAnthropicWithTools(
    model: string,
    req: LlmToolRequest,
  ): Promise<LlmToolResponse> {
    const anthropicMessages = toAnthropicMessages(req.messages);
    const body: Record<string, unknown> = {
      model,
      max_tokens: req.maxTokens ?? 3200,
      temperature: req.temperature ?? this.config.temperature ?? 0.55,
      system: req.systemPrompt,
      messages: anthropicMessages,
    };

    if (req.tools.length > 0 && req.toolChoice !== 'none') {
      body.tools = req.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parameters,
      }));
      if (req.toolChoice === 'required') body.tool_choice = { type: 'any' };
    }

    const payload = await postJsonWithTimeout<{
      content?: Array<{
        type: string;
        text?: string;
        id?: string;
        name?: string;
        input?: Record<string, unknown>;
      }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    }>(
      this.anthropicEndpoint(),
      this.anthropicHeaders(),
      body,
      this.resolveTimeoutMs(req),
      'Anthropic',
    );

    const textChunks: string[] = [];
    const toolCalls: LlmToolCall[] = [];
    for (const block of payload.content ?? []) {
      if (block.type === 'text' && block.text) textChunks.push(block.text);
      else if (block.type === 'tool_use' && block.name) {
        const args = isPlainRecord(block.input) ? block.input : {};
        toolCalls.push({
          id: block.id || `anthropic_call_${toolCalls.length + 1}`,
          name: block.name,
          arguments: args,
          rawArguments: JSON.stringify(args),
        });
      }
    }

    const content = textChunks.join('\n').trim();
    const tokensUsed =
      (payload.usage?.input_tokens ?? 0) + (payload.usage?.output_tokens ?? 0) ||
      Math.ceil((JSON.stringify(anthropicMessages).length + content.length) / 3);
    return { content, toolCalls, tokensUsed, model };
  }

  private async completeWithJsonToolFallback(req: LlmToolRequest): Promise<LlmToolResponse> {
    const protocolInstruction = [
      req.systemPrompt,
      '',
      '=== JSON TOOL CALLING PROTOCOL ===',
      'You must reply with a single valid JSON object ONLY:',
      '- To call one or more tools: { "thought": string, "tool_calls": [{ "name": string, "arguments": object }] }',
      '- To reply directly without calling tools: { "thought": string, "final_answer": string }',
      `Available tools:\n${JSON.stringify(req.tools, null, 2)}`,
    ].join('\n');

    const transcript = req.messages
      .map((m) => {
        if (m.role === 'user') return `[USER]\n${m.content}`;
        if (m.role === 'assistant') {
          const calls = m.toolCalls?.length
            ? `\nTool calls: ${JSON.stringify(m.toolCalls.map((c) => ({ name: c.name, arguments: c.arguments })))}`
            : '';
          return `[ASSISTANT]\n${m.content ?? ''}${calls}`;
        }
        return `[TOOL RESULT: ${m.toolName}]\n${m.content}`;
      })
      .join('\n\n');

    const res = await this.completeText({
      systemPrompt: protocolInstruction,
      userPrompt: transcript,
      tier: req.tier,
      maxTokens: req.maxTokens ?? 3200,
      temperature: req.temperature,
      jsonMode: true,
    });

    try {
      const parsed = JSON.parse(repairCommonJsonIssues(extractJsonBlock(res.text))) as {
        final_answer?: string;
        tool_calls?: Array<{ name?: string; arguments?: Record<string, unknown> }>;
      };
      const toolCalls: LlmToolCall[] = (parsed.tool_calls ?? [])
        .filter((tc): tc is { name: string; arguments?: Record<string, unknown> } =>
          Boolean(tc.name && typeof tc.name === 'string'),
        )
        .map((tc, idx) => {
          const args = isPlainRecord(tc.arguments) ? tc.arguments : {};
          return {
            id: `fallback_call_${Date.now()}_${idx + 1}`,
            name: tc.name,
            arguments: args,
            rawArguments: JSON.stringify(args),
          };
        });

      return {
        content: typeof parsed.final_answer === 'string' ? parsed.final_answer : '',
        toolCalls,
        tokensUsed: res.tokensUsed,
        model: res.model,
        usedJsonFallback: true,
      };
    } catch {
      return {
        content: res.text.trim(),
        toolCalls: [],
        tokensUsed: res.tokensUsed,
        model: res.model,
        usedJsonFallback: true,
      };
    }
  }
}
