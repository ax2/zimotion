import { AuthoringError } from "./diagnostics.js";

const stages = {
  zimotion_creative_outline_v1: "plan",
  zimotion_story_v1: "story",
  zimotion_program_files_v1: "program",
  zimotion_program_repair_v1: "repair",
  zimotion_visual_notes_v1: "critique",
} as const;
export type ResponseFormat = keyof typeof stages;

export interface OpenAIUsage {
  readonly step: (typeof stages)[ResponseFormat];
  readonly status:
    | "parsed"
    | "incomplete"
    | "refused"
    | "invalid"
    | "cancelled"
    | "timeout"
    | "http_error"
    | "transport_error";
  readonly elapsedMs: number;
  readonly inputTokens: number | null;
  readonly cachedInputTokens: number | null;
  readonly outputTokens: number | null;
  readonly reasoningTokens: number | null;
  readonly totalTokens: number | null;
}

export type OpenAIUsageListener = (entry: OpenAIUsage) => void;

export function failureStatus(error: unknown): OpenAIUsage["status"] {
  if (error instanceof AuthoringError) {
    switch (error.code) {
      case "PROVIDER_INCOMPLETE":
        return "incomplete";
      case "PROVIDER_REFUSAL":
        return "refused";
      case "PROVIDER_OUTPUT":
        return "invalid";
      case "CREATIVE_CANCELLED":
        return "cancelled";
      case "PROVIDER_TIMEOUT":
        return "timeout";
      case "PROVIDER_HTTP":
        return "http_error";
    }
  }
  return "transport_error";
}

function field(data: unknown, key: string): unknown {
  return data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.hasOwn(data, key)
    ? (data as Record<string, unknown>)[key]
    : undefined;
}
function count(value: unknown, limit: number | null = Number.MAX_SAFE_INTEGER) {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    (limit === null || value <= limit)
    ? value
    : null;
}

export function usageRecord(
  name: ResponseFormat,
  status: OpenAIUsage["status"],
  started: number,
  body: unknown,
): OpenAIUsage {
  const usage = field(body, "usage");
  const inputTokens = count(field(usage, "input_tokens"));
  const outputTokens = count(field(usage, "output_tokens"));
  return {
    step: stages[name],
    status,
    elapsedMs: Math.round(performance.now() - started),
    inputTokens,
    cachedInputTokens: count(
      field(field(usage, "input_tokens_details"), "cached_tokens"),
      inputTokens,
    ),
    outputTokens,
    reasoningTokens: count(
      field(field(usage, "output_tokens_details"), "reasoning_tokens"),
      outputTokens,
    ),
    totalTokens: count(field(usage, "total_tokens")),
  };
}
