import type { ProgramProvider } from "./program-assistance.js";
import { requestStructuredOutput } from "./openai-responses.js";
import type { OpenAIUsageListener } from "./openai-usage.js";

export function createOpenAIProgramProvider(
  model: string,
  onUsage?: OpenAIUsageListener,
): ProgramProvider {
  return {
    generateFiles(
      { instructions, input, responseSchema, reviewSheet },
      signal,
    ) {
      return requestStructuredOutput(
        model,
        {
          instructions,
          input,
          ...(reviewSheet && !input.repair && { image: reviewSheet }),
          schema: responseSchema,
          name: input.repair
            ? "zimotion_program_repair_v1"
            : "zimotion_program_files_v1",
          maxTokens: 16000,
        },
        signal,
        onUsage,
      );
    },
  };
}
