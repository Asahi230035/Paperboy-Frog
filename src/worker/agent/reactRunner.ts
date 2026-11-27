import type { LlmChatMessage, LlmToolCall, LlmToolRequest, LlmToolResponse } from '../llm/client';
import type { AgentToolRegistry } from './toolRegistry';
import type { AgentRunResult, AgentRunnerHooks, AgentToolExecutionTrace } from './types';

export interface ToolCapableLlm {
  completeWithTools(req: LlmToolRequest): Promise<LlmToolResponse>;
}

export interface ReActRunnerOptions {
  llm: ToolCapableLlm;
  systemPrompt: string;
  initialMessages: readonly LlmChatMessage[];
  registry: AgentToolRegistry;
  tier?: 'fast' | 'strong';
  maxSteps?: number;
  maxTokensPerCall?: number;
  temperature?: number;
  /** Optional token budget guard (returns false when exhausted) */
  canSpendTokens?: (estimated: number) => boolean;
  recordTokens?: (actual: number) => void;
  /** Optional predicate to terminate loop early once a terminal tool succeeds */
  shouldStopAfterTool?: (toolName: string, ok: boolean, output: unknown) => boolean;
  /** Optional convergence nudge injected before the final step */
  convergencePrompt?: string;
  /** Optional guard: if LLM emits 0 tool calls before completion, nudge it to call a tool instead of exiting early */
  requireCompletionCheck?: {
    isComplete: () => boolean;
    nudgePrompt: string;
  };
  /** Optional abort check (e.g. task cancelled) */
  isAborted?: () => boolean;
  hooks?: AgentRunnerHooks;
}

/**
 * Lightweight zero-framework ReAct (Reason + Act) tool-calling loop with hard step & token
 * circuit-breakers, parallel tool execution, and optional convergence nudging.
 */
export async function runReActAgent(options: ReActRunnerOptions): Promise<AgentRunResult> {
  const maxSteps = Math.max(1, Math.min(20, options.maxSteps ?? 8));
  const messages: LlmChatMessage[] = [...options.initialMessages];
  const toolDefs = options.registry.toLlmDefinitions();
  const traces: AgentToolExecutionTrace[] = [];

  let totalTokens = 0;
  let stepsUsed = 0;
  let finalText = '';
  let convergenceInjected = false;
  let nudgedNoToolCount = 0;

  for (let step = 1; step <= maxSteps; step += 1) {
    if (options.isAborted?.()) {
      return {
        finalText,
        stepsUsed,
        tokensUsed: totalTokens,
        stoppedReason: 'aborted',
        traces,
        messages,
      };
    }

    if (options.canSpendTokens && !options.canSpendTokens(1500)) {
      return {
        finalText,
        stepsUsed,
        tokensUsed: totalTokens,
        stoppedReason: 'token_budget',
        traces,
        messages,
      };
    }

    // Gently nudge the agent to wrap up when approaching the step ceiling
    if (
      !convergenceInjected &&
      options.convergencePrompt &&
      maxSteps >= 3 &&
      step === maxSteps - 1
    ) {
      convergenceInjected = true;
      messages.push({
        role: 'user',
        content: options.convergencePrompt,
      });
    }

    options.hooks?.onStepStart?.(step, maxSteps);
    stepsUsed = step;

    const response = await options.llm.completeWithTools({
      systemPrompt: options.systemPrompt,
      messages,
      tools: toolDefs,
      tier: options.tier ?? 'strong',
      maxTokens: options.maxTokensPerCall ?? 3600,
      temperature: options.temperature,
      toolChoice: toolDefs.length > 0 ? 'auto' : 'none',
    });

    totalTokens += response.tokensUsed;
    options.recordTokens?.(response.tokensUsed);

    if (response.content.trim()) {
      finalText = response.content.trim();
      options.hooks?.onAssistantText?.(step, finalText);
    }

    if (response.toolCalls.length === 0) {
      messages.push({ role: 'assistant', content: response.content });
      if (
        options.requireCompletionCheck &&
        !options.requireCompletionCheck.isComplete() &&
        nudgedNoToolCount < 2 &&
        step < maxSteps
      ) {
        nudgedNoToolCount += 1;
        messages.push({
          role: 'user',
          content: options.requireCompletionCheck.nudgePrompt,
        });
        continue;
      }
      return {
        finalText,
        stepsUsed,
        tokensUsed: totalTokens,
        stoppedReason: 'completed',
        traces,
        messages,
      };
    }

    messages.push({
      role: 'assistant',
      content: response.content || null,
      toolCalls: response.toolCalls,
    });

    let earlyStop = false;

    const executeOne = async (call: LlmToolCall) => {
      const toolDef = options.registry.get(call.name);
      options.hooks?.onToolStart?.(step, call, toolDef?.statusLabel);
      const outcome = await options.registry.invoke(call.name, call.arguments);
      const trace: AgentToolExecutionTrace = {
        step,
        toolName: call.name,
        args: call.arguments,
        ok: outcome.ok,
        durationMs: outcome.durationMs,
        summary: outcome.summary,
      };
      traces.push(trace);
      options.hooks?.onToolEnd?.(trace);

      if (options.shouldStopAfterTool?.(call.name, outcome.ok, outcome.output)) {
        earlyStop = true;
      }

      return {
        role: 'tool' as const,
        toolCallId: call.id,
        toolName: call.name,
        content: outcome.serialized,
      };
    };

    const toolResultMessages = await Promise.all(response.toolCalls.map(executeOne));
    messages.push(...toolResultMessages);

    if (earlyStop) {
      return {
        finalText,
        stepsUsed,
        tokensUsed: totalTokens,
        stoppedReason: 'completed',
        traces,
        messages,
      };
    }
  }

  return {
    finalText,
    stepsUsed,
    tokensUsed: totalTokens,
    stoppedReason: 'max_steps',
    traces,
    messages,
  };
}
