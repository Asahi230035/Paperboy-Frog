import type { ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import type { LlmChatMessage } from './client';

export function isPlainRecord(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

export async function postJsonWithTimeout<T>(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
  providerLabel: string,
): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const detail = await readApiErrorSnippet(response);
    throw new Error(
      `${providerLabel} API failed (${response.status})${detail ? `: ${detail}` : ''}`,
    );
  }

  return (await response.json()) as T;
}

export async function readApiErrorSnippet(response: Response): Promise<string> {
  try {
    const raw = (await response.text()).trim();
    if (!raw) return '';
    try {
      const parsed = JSON.parse(raw) as {
        error?: { message?: string } | string;
        message?: string;
      };
      const msg =
        (typeof parsed.error === 'object' ? parsed.error?.message : parsed.error) ?? parsed.message;
      if (typeof msg === 'string' && msg.trim()) {
        return msg.trim().slice(0, 240);
      }
    } catch {
      // fall back to plain snippet
    }
    return raw.replace(/\s+/g, ' ').slice(0, 240);
  } catch {
    return '';
  }
}

export function extractJsonBlock(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export function repairCommonJsonIssues(raw: string): string {
  return raw.replace(/,\s*([}\]])/g, '$1').trim();
}

export function safeParseToolArgs(raw: string, hitLengthCap = false): Record<string, unknown> {
  const trimmed = raw.trim();
  if (!trimmed) return {};
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return isPlainRecord(parsed) ? parsed : {};
  } catch {
    try {
      const parsed: unknown = JSON.parse(repairCommonJsonIssues(extractJsonBlock(trimmed)));
      return isPlainRecord(parsed) ? parsed : {};
    } catch (error) {
      return {
        __truncatedJson: true,
        __hitLengthCap: hitLengthCap,
        __parseError: error instanceof Error ? error.message : 'Malformed JSON tool arguments',
      };
    }
  }
}

export function safeParseJsonOrWrap(content: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(content);
    if (isPlainRecord(parsed)) return parsed;
    return { result: parsed };
  } catch {
    return { result: content };
  }
}

const UNSUPPORTED_GEMINI_SCHEMA_KEYS = new Set([
  'additionalProperties',
  '$schema',
  'default',
  'pattern',
  'minLength',
  'maxLength',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minItems',
  'maxItems',
]);

export function stripUnsupportedGeminiSchemaKeys(
  schema: Record<string, unknown>,
): Record<string, unknown> {
  if (Array.isArray(schema.anyOf)) {
    const variants = schema.anyOf.filter(isPlainRecord);
    const constVals = variants
      .map((v) =>
        'const' in v
          ? v.const
          : Array.isArray(v.enum) && v.enum.length === 1
            ? v.enum[0]
            : undefined,
      )
      .filter((v) => v !== undefined);
    if (constVals.length > 0 && constVals.length === variants.length) {
      const allNumbers = constVals.every((v) => typeof v === 'number');
      const base: Record<string, unknown> = {
        type: allNumbers ? 'integer' : 'string',
        ...(allNumbers ? {} : { enum: constVals.map(String) }),
      };
      if (typeof schema.description === 'string') base.description = schema.description;
      return base;
    }
    const firstValid = variants[0];
    if (firstValid) {
      return stripUnsupportedGeminiSchemaKeys({
        ...firstValid,
        ...(typeof schema.description === 'string' ? { description: schema.description } : {}),
      });
    }
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema)) {
    if (UNSUPPORTED_GEMINI_SCHEMA_KEYS.has(k)) continue;
    if (Array.isArray(v)) {
      out[k] = v.map((item) =>
        isPlainRecord(item) ? stripUnsupportedGeminiSchemaKeys(item) : item,
      );
    } else if (isPlainRecord(v)) {
      out[k] = stripUnsupportedGeminiSchemaKeys(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function toOpenAiMessages(
  systemPrompt: string,
  messages: readonly LlmChatMessage[],
): ChatCompletionMessageParam[] {
  const out: ChatCompletionMessageParam[] = [{ role: 'system', content: systemPrompt }];
  for (const msg of messages) {
    if (msg.role === 'user') {
      out.push({ role: 'user', content: msg.content });
    } else if (msg.role === 'assistant') {
      if (msg.toolCalls && msg.toolCalls.length > 0) {
        out.push({
          role: 'assistant',
          content: msg.content ?? null,
          tool_calls: msg.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function' as const,
            function: {
              name: tc.name,
              arguments: tc.rawArguments ?? JSON.stringify(tc.arguments),
            },
          })),
        });
      } else {
        out.push({ role: 'assistant', content: msg.content ?? '' });
      }
    } else if (msg.role === 'tool') {
      out.push({ role: 'tool', tool_call_id: msg.toolCallId, content: msg.content });
    }
  }
  return out;
}

export function toGeminiContents(
  messages: readonly LlmChatMessage[],
): Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];
  for (const msg of messages) {
    if (msg.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: msg.content }] });
    } else if (msg.role === 'assistant') {
      const parts: Array<Record<string, unknown>> = [];
      if (msg.content) parts.push({ text: msg.content });
      for (const tc of msg.toolCalls ?? []) {
        parts.push({ functionCall: { name: tc.name, args: tc.arguments } });
      }
      if (parts.length > 0) contents.push({ role: 'model', parts });
    } else if (msg.role === 'tool') {
      const fnPart = {
        functionResponse: { name: msg.toolName, response: safeParseJsonOrWrap(msg.content) },
      };
      const prev = contents[contents.length - 1];
      if (prev && prev.role === 'user' && prev.parts.every((p) => 'functionResponse' in p)) {
        prev.parts.push(fnPart);
      } else {
        contents.push({ role: 'user', parts: [fnPart] });
      }
    }
  }
  return contents;
}

export function toAnthropicMessages(
  messages: readonly LlmChatMessage[],
): Array<{ role: 'user' | 'assistant'; content: unknown }> {
  const out: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];
  for (const msg of messages) {
    if (msg.role === 'user') {
      out.push({ role: 'user', content: msg.content });
    } else if (msg.role === 'assistant') {
      const blocks: Array<Record<string, unknown>> = [];
      if (msg.content) blocks.push({ type: 'text', text: msg.content });
      for (const tc of msg.toolCalls ?? []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.arguments });
      }
      out.push({ role: 'assistant', content: blocks.length > 0 ? blocks : '' });
    } else if (msg.role === 'tool') {
      const resultBlock = {
        type: 'tool_result',
        tool_use_id: msg.toolCallId,
        content: msg.content,
      };
      const prev = out[out.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        (prev.content as Array<Record<string, unknown>>).push(resultBlock);
      } else {
        out.push({ role: 'user', content: [resultBlock] });
      }
    }
  }
  return out;
}
