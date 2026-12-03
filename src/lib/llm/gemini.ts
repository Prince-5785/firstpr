import { z } from "zod";
import { LlmBriefingSchema, type LlmBriefing } from "../../domain/briefing";
import { AppError } from "../errors";
import { buildUserPrompt, SYSTEM_PROMPT } from "./prompt";
import type { BriefingLlm, BriefingPromptInput } from "./types";

export const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

// Gemini takes a JSON Schema for structured output; `$schema` is not part of what it documents.
const { $schema: _drop, ...BRIEFING_JSON_SCHEMA } = z.toJSONSchema(LlmBriefingSchema) as Record<
  string,
  unknown
>;

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
}

export interface RetryOptions {
  /** Extra rounds after the first, once every key was busy. */
  retries: number;
  baseDelayMs: number;
  /** Never wait longer than this; if Gemini asks for more, give up so a user isn't left waiting. */
  maxDelayMs: number;
}

/** The app's default: about 1 s, 2 s, then give up (scripts wrap the LLM with longer waits). */
export const DEFAULT_RETRY: RetryOptions = { retries: 2, baseDelayMs: 1_000, maxDelayMs: 8_000 };

/** Exponential backoff with full jitter, but never shorter than the server's own retry hint. */
export function backoffMs(attempt: number, o: RetryOptions, hintMs = 0, random = Math.random): number {
  const exp = Math.min(o.maxDelayMs, o.baseDelayMs * 2 ** attempt);
  return Math.max(hintMs, Math.round(random() * exp));
}

/** Gemini puts a google.rpc.RetryInfo `retryDelay: "17s"` in 429 bodies. */
export function retryHintMs(body: string): number {
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  return m ? Math.round(Number(m[1]) * 1000) : 0;
}

/** 401/403, or 400 API_KEY_INVALID: this key is bad, but another key may work. */
const isKeyRejected = (status: number, body: string) =>
  status === 401 || status === 403 || (status === 400 && body.includes("API_KEY_INVALID"));

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Google Gemini implementation of BriefingLlm (free tier via Google AI Studio). Same prompt and schema as Claude.
 * Several keys rotate round-robin; a busy (429) or rejected key moves on to the next one, and when every key
 * is busy (or Gemini is overloaded) the call backs off exponentially.
 */
export class GeminiBriefingLlm implements BriefingLlm {
  private readonly keys: string[];
  private next = 0;

  constructor(
    apiKeys: string | string[],
    readonly model: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly retry: RetryOptions = DEFAULT_RETRY,
    private readonly wait: (ms: number) => Promise<void> = sleep,
  ) {
    this.keys = (Array.isArray(apiKeys) ? apiKeys : [apiKeys]).filter(Boolean);
    if (this.keys.length === 0) throw new Error("GeminiBriefingLlm needs at least one API key");
  }

  async generate(input: BriefingPromptInput): Promise<LlmBriefing> {
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: buildUserPrompt(input) }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: BRIEFING_JSON_SCHEMA,
        maxOutputTokens: 16000,
      },
    });
    const rejected = new Set<string>();
    for (let attempt = 0; ; attempt++) {
      let hint = 0;
      let last: "busy" | "overloaded" | "network" = "busy";
      for (let i = 0; i < this.keys.length; i++) {
        const key = this.keys[this.next++ % this.keys.length] as string;
        if (rejected.has(key)) continue;
        let res: Response;
        try {
          res = await this.fetchImpl(
            `${GEMINI_API}/models/${encodeURIComponent(this.model)}:generateContent`,
            {
              method: "POST",
              // Header, not ?key=, so the key never lands in URL logs.
              headers: { "content-type": "application/json", "x-goog-api-key": key },
              body,
            },
          );
        } catch {
          last = "network";
          break; // the network is down for every key alike
        }
        if ([400, 401, 403, 429].includes(res.status)) {
          const text = await res.text();
          if (res.status === 429) {
            hint = Math.max(hint, retryHintMs(text));
            continue;
          }
          if (!isKeyRejected(res.status, text))
            throw new AppError("upstream_error", `AI request failed (${res.status})`);
          rejected.add(key);
          continue;
        }
        if (res.status === 503) {
          last = "overloaded";
          break; // the model is overloaded, not the key
        }
        if (!res.ok) throw new AppError("upstream_error", `AI request failed (${res.status})`);
        return parseResponse((await res.json()) as GeminiResponse);
      }
      if (rejected.size === this.keys.length) throw new AppError("upstream_error", "The AI key was rejected");
      const delay = backoffMs(attempt, this.retry, hint);
      if (attempt >= this.retry.retries || delay > this.retry.maxDelayMs) {
        if (last === "network") throw new AppError("upstream_error", "AI request failed (network)");
        throw new AppError("rate_limited", "AI is busy, try again in a minute");
      }
      await this.wait(delay);
    }
  }
}

function parseResponse(data: GeminiResponse): LlmBriefing {
  const candidate = data.candidates?.[0];
  if (data.promptFeedback?.blockReason || !candidate)
    throw new AppError("upstream_error", "The AI declined to brief this issue");
  if (candidate.finishReason === "MAX_TOKENS")
    throw new AppError("upstream_error", "The AI response was cut off");
  if (candidate.finishReason && candidate.finishReason !== "STOP")
    throw new AppError("upstream_error", "The AI declined to brief this issue");
  const text = (candidate.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? "")
    .join("");
  try {
    return LlmBriefingSchema.parse(JSON.parse(text));
  } catch {
    throw new AppError("upstream_error", "The AI returned an invalid briefing");
  }
}

/** `apiKeys` may be one key or a comma-separated list (GEMINI_API_KEY=key1,key2). */
export function createGeminiLlm(
  apiKeys: string,
  model: string,
  fetchImpl: typeof fetch = fetch,
): BriefingLlm {
  const keys = apiKeys
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  return new GeminiBriefingLlm(keys, model, fetchImpl);
}
