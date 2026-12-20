export interface AiAssistResult {
  summary: string;
  quickChecks: string[];
  suggestedTitle: string;
  suggestedDescription: string;
  escalationAdvice: string;
}

export interface AiProvider {
  assist(description: string, signal?: AbortSignal): Promise<AiAssistResult>;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');
