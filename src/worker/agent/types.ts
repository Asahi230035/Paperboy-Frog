import { z } from 'zod';
import type { LlmChatMessage, LlmToolCall, LlmToolDefinition } from '../llm/client';

export type AgentMode = 'chat' | 'editorial';

export interface AgentTool<TInput = Record<string, unknown>, TOutput = unknown> {
  name: string;
  description: string;
  /** Human-readable Chinese status message shown while the frog runs this tool */
  statusLabel?: string;
  inputSchema: z.ZodType<TInput, z.ZodTypeDef, unknown>;
  execute: (input: TInput) => Promise<TOutput> | TOutput;
}

export interface AgentToolExecutionTrace {
  step: number;
  toolName: string;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  summary: string;
}

export interface AgentRunResult {
  finalText: string;
  stepsUsed: number;
  tokensUsed: number;
  stoppedReason: 'completed' | 'max_steps' | 'token_budget' | 'aborted';
  traces: AgentToolExecutionTrace[];
  messages: LlmChatMessage[];
}

export interface AgentRunnerHooks {
  onStepStart?: (step: number, maxSteps: number) => void;
  onToolStart?: (step: number, call: LlmToolCall, statusLabel?: string) => void;
  onToolEnd?: (trace: AgentToolExecutionTrace) => void;
  onAssistantText?: (step: number, text: string) => void;
}

/**
 * Lightweight zero-dependency Zod -> JSON Schema converter supporting the schema types
 * used across Frog Agent tools (object, string, number, boolean, array, enum, optional, default, union, record).
 */
export function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const def = schema._def as Record<string, unknown>;
  const typeName = def.typeName as string | undefined;
  const description = schema.description;

  const attachDescription = (obj: Record<string, unknown>): Record<string, unknown> => {
    if (description) {
      return { ...obj, description };
    }
    return obj;
  };

  switch (typeName) {
    case 'ZodOptional':
    case 'ZodNullable':
    case 'ZodDefault': {
      const inner = zodToJsonSchema(def.innerType as z.ZodTypeAny);
      return attachDescription(inner);
    }

    case 'ZodEffects': {
      const inner = zodToJsonSchema(def.schema as z.ZodTypeAny);
      return attachDescription(inner);
    }

    case 'ZodString':
      return attachDescription({ type: 'string' });

    case 'ZodNumber': {
      const checks = (def.checks as Array<{ kind?: string }> | undefined) ?? [];
      const isInt = checks.some((c) => c.kind === 'int');
      return attachDescription({ type: isInt ? 'integer' : 'number' });
    }

    case 'ZodBoolean':
      return attachDescription({ type: 'boolean' });

    case 'ZodEnum':
      return attachDescription({
        type: 'string',
        enum: [...((def.values as string[]) ?? [])],
      });

    case 'ZodLiteral':
      return attachDescription({
        type:
          typeof def.value === 'number'
            ? 'number'
            : typeof def.value === 'boolean'
              ? 'boolean'
              : 'string',
        enum: [def.value],
      });

    case 'ZodArray':
      return attachDescription({
        type: 'array',
        items: zodToJsonSchema(def.type as z.ZodTypeAny),
      });

    case 'ZodRecord':
      return attachDescription({
        type: 'object',
        additionalProperties: zodToJsonSchema(def.valueType as z.ZodTypeAny),
      });

    case 'ZodUnion': {
      const options = (def.options as z.ZodTypeAny[]) ?? [];
      return attachDescription({
        anyOf: options.map((opt) => zodToJsonSchema(opt)),
      });
    }

    case 'ZodObject': {
      const shapeFn = def.shape as
        (() => Record<string, z.ZodTypeAny>) | Record<string, z.ZodTypeAny>;
      const shape = typeof shapeFn === 'function' ? shapeFn() : shapeFn;
      const properties: Record<string, unknown> = {};
      const required: string[] = [];

      for (const [key, fieldSchema] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(fieldSchema);
        if (!isOptionalField(fieldSchema)) {
          required.push(key);
        }
      }

      const out: Record<string, unknown> = {
        type: 'object',
        properties,
      };
      if (required.length > 0) {
        out.required = required;
      }
      return attachDescription(out);
    }

    default:
      return attachDescription({ type: 'string' });
  }
}

function isOptionalField(schema: z.ZodTypeAny): boolean {
  const typeName = (schema._def as Record<string, unknown>).typeName as string | undefined;
  return typeName === 'ZodOptional' || typeName === 'ZodDefault';
}

export function toolToLlmDefinition(tool: AgentTool<unknown, unknown>): LlmToolDefinition {
  const jsonSchema = zodToJsonSchema(tool.inputSchema);
  return {
    name: tool.name,
    description: tool.description,
    parameters:
      jsonSchema.type === 'object'
        ? jsonSchema
        : { type: 'object', properties: { value: jsonSchema }, required: ['value'] },
  };
}
