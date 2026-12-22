import { AuthoringError, assertAuthoringActive } from "./diagnostics.js";
import {
  failureStatus,
  usageRecord,
  type ResponseFormat,
  type OpenAIUsage,
  type OpenAIUsageListener,
} from "./openai-usage.js";

function fail(code: string, message: string, hint: string): never {
  throw new AuthoringError(code, "provider.openai", message, hint);
}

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
      "The provider did not finish the response",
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
    if ("status" in item && item.status !== "completed")
      fail(
        "PROVIDER_INCOMPLETE",
        "The provider returned an incomplete message",
        "Use a smaller request.",
      );
    for (const part of item.content as unknown[]) {
      if (!part || typeof part !== "object" || !("type" in part)) continue;
      if (part.type === "refusal")
        fail(
          "PROVIDER_REFUSAL",
          "The provider declined the request",
          "Review the request or continue offline.",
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
      "The structured response was not valid JSON",
      "Use a Structured Outputs model or continue offline.",
    );
  }
  return fail(
    "PROVIDER_OUTPUT",
    "The provider did not return one structured response",
    "Use a Structured Outputs model.",
  );
}

export async function requestStructuredOutput(
  model: string,
  {
    instructions,
    input,
    schema,
    name,
    maxTokens,
    image,
  }: {
    instructions: string;
    input: unknown;
    schema: unknown;
    name: ResponseFormat;
    maxTokens: number;
    image?: Uint8Array;
  },
  signal?: AbortSignal,
  onUsage?: OpenAIUsageListener,
) {
  assertAuthoringActive(signal);
  if (typeof model !== "string" || !model.trim() || model.length > 128)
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
      "Configure the provider key or continue offline with an external author.",
    );
  const deadline = AbortSignal.timeout(90_000);
  let response: Response;
  let body: unknown;
  const started = performance.now();
  let status: OpenAIUsage["status"] = "parsed";
  try {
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
          input: image
            ? [
                {
                  role: "user",
                  content: [
                    { type: "input_text", text: JSON.stringify(input) },
                    {
                      type: "input_image",
                      image_url:
                        "data:image/png;base64," +
                        Buffer.from(image).toString("base64"),
                      detail: "high",
                    },
                  ],
                },
              ]
            : JSON.stringify(input),
          store: false,
          max_output_tokens: maxTokens,
          text: {
            format: {
              type: "json_schema",
              name,
              strict: true,
              schema,
            },
          },
        }),
      });
      if (!response.ok) await response.body?.cancel();
      else body = await response.json();
    } catch {
      assertAuthoringActive(signal);
      if (deadline.aborted)
        fail(
          "PROVIDER_TIMEOUT",
          "OpenAI did not respond within 90 seconds",
          "Retry when available or continue offline.",
        );
      fail(
        "PROVIDER_TRANSPORT",
        "Could not read a response from OpenAI",
        "Check network access and retry the request.",
      );
    }
    assertAuthoringActive(signal);
    if (!response.ok)
      fail(
        "PROVIDER_HTTP",
        "OpenAI returned HTTP " + response.status,
        "Check model access, credentials, account limits and network settings.",
      );

    return readResponse(body);
  } catch (error) {
    status = failureStatus(error);
    throw error;
  } finally {
    onUsage?.(usageRecord(name, status, started, body));
  }
}
