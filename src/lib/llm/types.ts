import type { LlmBriefing } from "../../domain/briefing";

export interface BriefingPromptInput {
  repo: string;
  issue: {
    title: string;
    body: string;
    url: string;
    labels: string[];
    comments: { author: string; body: string }[];
  };
  readme: string;
  contributing: string;
  treePaths: string[];
  candidates: { path: string; reasons: string[]; snippet: string | null }[];
}

/** The single function the app uses to talk to an LLM (SPEC §15: keep the call behind one function). */
export interface BriefingLlm {
  readonly model: string;
  generate(input: BriefingPromptInput): Promise<LlmBriefing>;
}
