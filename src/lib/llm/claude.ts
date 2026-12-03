import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { LlmBriefingSchema, type LlmBriefing } from "../../domain/briefing";
import { AppError } from "../errors";
import { buildUserPrompt, SYSTEM_PROMPT } from "./prompt";
import type { BriefingLlm, BriefingPromptInput } from "./types";

/** Claude implementation of BriefingLlm: structured output validated against LlmBriefingSchema. */
export class ClaudeBriefingLlm implements BriefingLlm {
  constructor(
    private readonly client: Anthropic,
    readonly model: string,
  ) {}

  async generate(input: BriefingPromptInput): Promise<LlmBriefing> {
    try {
      const response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: betaZodOutputFormat(LlmBriefingSchema) },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildUserPrompt(input) }],
      });
      if (response.stop_reason === "refusal")
        throw new AppError("upstream_error", "The AI declined to brief this issue");
      if (response.stop_reason === "max_tokens")
        throw new AppError("upstream_error", "The AI response was cut off");
      if (!response.parsed_output)
        throw new AppError("upstream_error", "The AI returned an invalid briefing");
      return response.parsed_output;
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof Anthropic.RateLimitError)
        throw new AppError("rate_limited", "AI is busy, try again in a minute");
      if (err instanceof Anthropic.APIError)
        throw new AppError("upstream_error", `AI request failed (${err.status ?? "network"})`);
      throw err;
    }
  }
}

export function createClaudeLlm(apiKey: string | undefined, model: string): BriefingLlm {
  return new ClaudeBriefingLlm(new Anthropic(apiKey ? { apiKey } : {}), model);
}
