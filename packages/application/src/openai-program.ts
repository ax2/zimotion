import type { ProgramProvider } from "./program-assistance.js";
import { requestStructuredOutput } from "./openai-responses.js";

export function createOpenAIProgramProvider(model: string): ProgramProvider {
  return {
    generateFiles({ instructions, input, responseSchema }, signal) {
      return requestStructuredOutput(
        model,
        {
          instructions,
          input,
          schema: responseSchema,
          name: "zimotion_program_files_v1",
          maxTokens: 16000,
        },
        signal,
      );
    },
  };
}
