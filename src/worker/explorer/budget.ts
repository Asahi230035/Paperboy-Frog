export interface ExploreBudgetLimits {
  maxSearchRounds: number;
  maxAgentSteps: number;
  maxLlmTokens: number;
  maxHttpRequests: number;
}

export interface ExploreBudgetUsage {
  roundsUsed: number;
  stepsUsed: number;
  tokensUsed: number;
  httpRequestsUsed: number;
}

export const DEFAULT_BUDGET_LIMITS: ExploreBudgetLimits = {
  maxSearchRounds: 4,
  maxAgentSteps: 12,
  maxLlmTokens: 64_000,
  maxHttpRequests: 48,
};

/**
 * Hard circuit-breaker capping search rounds, agent steps, HTTP fetches, and LLM token spend per editorial task.
 */
export class ExploreBudgetLimiter {
  private readonly limits: ExploreBudgetLimits;
  private roundsUsed = 0;
  private stepsUsed = 0;
  private tokensUsed = 0;
  private httpRequestsUsed = 0;

  constructor(limits: Partial<ExploreBudgetLimits> = {}) {
    this.limits = { ...DEFAULT_BUDGET_LIMITS, ...limits };
  }

  getLimits(): Readonly<ExploreBudgetLimits> {
    return this.limits;
  }

  canStartRound(): boolean {
    return this.roundsUsed < this.limits.maxSearchRounds && !this.isExhausted();
  }

  consumeRound(): boolean {
    if (!this.canStartRound()) return false;
    this.roundsUsed += 1;
    return true;
  }

  recordStep(step: number): void {
    this.stepsUsed = Math.max(this.stepsUsed, step);
  }

  canMakeHttpRequest(count = 1): boolean {
    return this.httpRequestsUsed + count <= this.limits.maxHttpRequests;
  }

  consumeHttpRequests(count = 1): boolean {
    if (!this.canMakeHttpRequest(count)) return false;
    this.httpRequestsUsed += count;
    return true;
  }

  canSpendTokens(estimatedTokens = 1): boolean {
    return this.tokensUsed + estimatedTokens <= this.limits.maxLlmTokens;
  }

  recordTokens(actualTokens: number): void {
    this.tokensUsed += Math.max(0, Math.floor(actualTokens));
  }

  isExhausted(): boolean {
    return (
      this.tokensUsed >= this.limits.maxLlmTokens ||
      this.httpRequestsUsed >= this.limits.maxHttpRequests
    );
  }

  getUsage(): ExploreBudgetUsage {
    return {
      roundsUsed: this.roundsUsed,
      stepsUsed: this.stepsUsed,
      tokensUsed: this.tokensUsed,
      httpRequestsUsed: this.httpRequestsUsed,
    };
  }
}
