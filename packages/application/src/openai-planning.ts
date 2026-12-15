import schema from "./creative-v1.schema.json" with { type: "json" };
import type { CreativeProvider } from "./creative.js";
import { assertPlanningActive } from "./creative.js";
import { AuthoringError } from "./diagnostics.js";

function fail(code: string, message: string, hint: string): never {
  throw new AuthoringError(code, "provider.openai", message, hint);
}

const instructions = [
  "Create a short, art-directed exhibition title film from the user's brief.",
  "Write in the user's language. Give the film one clear subject and a deliberate opening, reveal and hold.",
  "The renderer draws one procedural motif. Aura is a cloud of interference bands, weave is folded filaments, and orbit is a system of orbital paths.",
  "Bloom is a three-dimensional iridescent flower unfolding into a burst of sparks. Tide is a gilded woodcut of a cresting sea and a vermilion sun. For these two motifs you may leave both title and caption empty before closing to let the image lead.",
  "Opening establishes the motif, detail shows a closer angle, closing reserves a clean reading area for the brief title.",
  "Use concise titles with readable line lengths and a short optional caption. Do not invent facts, quotes, credits or assets.",
  "The total of storyboard durations must equal durationSeconds. Copy the exact brief title to the closing shot.",
].join(" ");

function readResponse(body: unknown): unknown {
  if (!body || typeof body !== "object" || !("status" in body))
    fail(
      "PROVIDER_OUTPUT",
      "The provider returned an unrecognized response",
      "Try again with a Structured Outputs model.",
    );
  if (body.status !== "completed")
    fail(
      "PROVIDER_INCOMPLETE",
      "The provider did not finish the creative outline",
      "Try a shorter request or another Structured Outputs model.",
    );
  const output =
    "output" in body && Array.isArray(body.output) ? body.output : [];
  const text: string[] = [];
  for (const item of output as unknown[]) {
    if (
      !item ||
      typeof item !== "object" ||
      !("type" in item) ||
      item.type !== "message" ||
      !("content" in item) ||
      !Array.isArray(item.content)
    )
      continue;
    for (const part of item.content as unknown[]) {
      if (!part || typeof part !== "object" || !("type" in part)) continue;
      if (part.type === "refusal")
        fail(
          "PROVIDER_REFUSAL",
          "The provider declined the creative request",
          "Review the request or write the plan without the provider.",
        );
      if (
        part.type === "output_text" &&
        "text" in part &&
        typeof part.text === "string"
      )
        text.push(part.text);
    }
  }
  try {
    if (text.length === 1) return JSON.parse(text[0]!);
  } catch {
    fail(
      "PROVIDER_OUTPUT",
      "The creative outline was not valid JSON",
      "Try again or write a plan that matches the published schema.",
    );
  }
  return fail(
    "PROVIDER_OUTPUT",
    "The provider did not return one creative outline",
    "Use a Structured Outputs model.",
  );
}

export function createOpenAIPlanningProvider(model: string): CreativeProvider {
  return {
    async generateOutline(request, signal) {
      assertPlanningActive(signal);
      if (typeof model !== "string" || !model.trim())
        fail(
          "PROVIDER_MODEL",
          "Choose an OpenAI model",
          "Pass --model with a Structured Outputs model available to your account.",
        );
      const key = process.env.OPENAI_API_KEY?.trim();
      if (!key)
        fail(
          "PROVIDER_CONFIG",
          "OPENAI_API_KEY is not set",
          "Configure the provider key or build an externally authored plan offline.",
        );
      const deadline = AbortSignal.timeout(90_000);
      let response: Response;
      let body: unknown;
      try {
        response = await fetch("https://api.openai.com/v1/responses", {
          method: "POST",
          redirect: "error",
          signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
          headers: {
            Authorization: "Bearer " + key,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: model.trim(),
            instructions,
            input: JSON.stringify(request),
            store: false,
            max_output_tokens: 6000,
            text: {
              format: {
                type: "json_schema",
                name: "zimotion_creative_outline_v1",
                strict: true,
                schema: schema.$defs.outline,
              },
            },
          }),
        });
        if (!response.ok) await response.body?.cancel();
        else body = await response.json();
      } catch {
        assertPlanningActive(signal);
        if (deadline.aborted)
          fail(
            "PROVIDER_TIMEOUT",
            "OpenAI did not respond within 90 seconds",
            "Retry when available or build a local plan.",
          );
        fail(
          "PROVIDER_TRANSPORT",
          "Could not read a response from OpenAI",
          "Check network access and retry the request.",
        );
      }
      assertPlanningActive(signal);
      if (!response.ok)
        fail(
          "PROVIDER_HTTP",
          "OpenAI returned HTTP " + response.status,
          "Check model access, credentials, account limits and network settings.",
        );
      return readResponse(body);
    },
  };
}
