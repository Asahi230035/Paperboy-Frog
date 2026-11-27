import type { LlmToolDefinition } from '../llm/client';
import { toolToLlmDefinition, type AgentTool } from './types';

export interface ToolInvokeOutcome {
  ok: boolean;
  output: unknown;
  serialized: string;
  summary: string;
  durationMs: number;
}

const MAX_TOOL_OUTPUT_CHARS = 12_000;

export class AgentToolRegistry {
  private readonly tools = new Map<string, AgentTool<unknown, unknown>>();

  register<TInput, TOutput>(tool: AgentTool<TInput, TOutput>): this {
    this.tools.set(tool.name, tool as AgentTool<unknown, unknown>);
    return this;
  }

  get(name: string): AgentTool<unknown, unknown> | undefined {
    return this.tools.get(name);
  }

  listNames(): string[] {
    return Array.from(this.tools.keys());
  }

  toLlmDefinitions(): LlmToolDefinition[] {
    return Array.from(this.tools.values()).map((tool) => toolToLlmDefinition(tool));
  }

  async invoke(name: string, rawArgs: Record<string, unknown>): Promise<ToolInvokeOutcome> {
    const started = Date.now();
    const tool = this.tools.get(name);
    if (!tool) {
      const errObj = {
        ok: false,
        error: `Unknown tool "${name}". Available tools: ${this.listNames().join(', ')}`,
      };
      return {
        ok: false,
        output: errObj,
        serialized: JSON.stringify(errObj),
        summary: `未知工具 ${name}`,
        durationMs: Math.max(1, Date.now() - started),
      };
    }

    if (rawArgs.__truncatedJson === true) {
      const detail =
        typeof rawArgs.__parseError === 'string' ? rawArgs.__parseError : 'JSON truncated';
      const errObj = {
        ok: false,
        error: `Arguments JSON for "${name}" was truncated or malformed (${detail}). Make article paragraphs more concise or synthesize fewer items, then call "${name}" again with complete JSON.`,
      };
      return {
        ok: false,
        output: errObj,
        serialized: JSON.stringify(errObj),
        summary: `工具参数 JSON 被截断，正在精简重试`,
        durationMs: Math.max(1, Date.now() - started),
      };
    }

    const parsed = tool.inputSchema.safeParse(rawArgs);
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `${i.path.join('.') || 'args'}: ${i.message}`)
        .join('; ');
      const errObj = { ok: false, error: `Invalid arguments for "${name}": ${issues}` };
      return {
        ok: false,
        output: errObj,
        serialized: JSON.stringify(errObj),
        summary: `参数校验失败：${issues.slice(0, 80)}`,
        durationMs: Math.max(1, Date.now() - started),
      };
    }

    try {
      const output = await tool.execute(parsed.data);
      const serialized = truncateSerializedOutput(safeSerialize(output));
      const summary = summarizeToolOutput(output);
      return {
        ok: true,
        output,
        serialized,
        summary,
        durationMs: Math.max(1, Date.now() - started),
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const errObj = { ok: false, error: msg };
      return {
        ok: false,
        output: errObj,
        serialized: JSON.stringify(errObj),
        summary: `执行出错：${msg.slice(0, 80)}`,
        durationMs: Math.max(1, Date.now() - started),
      };
    }
  }
}

function safeSerialize(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function truncateSerializedOutput(text: string): string {
  if (text.length <= MAX_TOOL_OUTPUT_CHARS) return text;
  const keep = MAX_TOOL_OUTPUT_CHARS - 96;
  return `${text.slice(0, keep)}... [truncated ${text.length - keep} chars]`;
}

function summarizeToolOutput(output: unknown): string {
  if (typeof output === 'string') return output.slice(0, 90);
  if (output && typeof output === 'object') {
    const rec = output as Record<string, unknown>;
    if (typeof rec.summary === 'string') return rec.summary.slice(0, 90);
    if (typeof rec.message === 'string') return rec.message.slice(0, 90);
    if (typeof rec.count === 'number') return `返回 ${rec.count} 条结果`;
  }
  return '执行完成';
}
