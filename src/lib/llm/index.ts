import { createClaudeLlm } from "./claude";
import { createGeminiLlm, DEFAULT_GEMINI_MODEL } from "./gemini";
import type { BriefingLlm } from "./types";

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

export interface LlmSettings {
  LLM_PROVIDER?: "claude" | "gemini";
  LLM_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  GEMINI_API_KEY?: string;
}

/**
 * Picks the briefing model: LLM_PROVIDER if set, else whichever key is present (Claude first).
 * Returns null when no key is configured.
 */
export function createBriefingLlm(s: LlmSettings): BriefingLlm | null {
  const provider = s.LLM_PROVIDER ?? (s.ANTHROPIC_API_KEY ? "claude" : s.GEMINI_API_KEY ? "gemini" : null);
  if (provider === "claude" && s.ANTHROPIC_API_KEY)
    return createClaudeLlm(s.ANTHROPIC_API_KEY, s.LLM_MODEL || DEFAULT_CLAUDE_MODEL);
  if (provider === "gemini" && s.GEMINI_API_KEY)
    return createGeminiLlm(s.GEMINI_API_KEY, s.LLM_MODEL || DEFAULT_GEMINI_MODEL);
  return null;
}
