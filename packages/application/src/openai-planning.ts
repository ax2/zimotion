import schema from "./creative-v1.schema.json" with { type: "json" };
import type { CreativeProvider } from "./creative.js";
import { requestStructuredOutput } from "./openai-responses.js";
import type { OpenAIUsageListener } from "./openai-usage.js";

const instructions = [
  "Create a short, art-directed exhibition title film from the user's brief.",
  "Write in the user's language. Give the film one clear subject and a deliberate opening, reveal and hold.",
  "The renderer draws one procedural motif. Aura is a cloud of interference bands, weave is folded filaments, and orbit is a system of orbital paths.",
  "Bloom is a three-dimensional iridescent flower unfolding into a burst of sparks. Tide is a gilded woodcut of a cresting sea and a vermilion sun. For these two motifs you may leave both title and caption empty before closing to let the image lead.",
  "Opening establishes the motif, detail shows a closer angle, closing reserves a clean reading area for the brief title.",
  "Use concise titles with readable line lengths and a short optional caption. Do not invent facts, quotes, credits or assets.",
  "The total of storyboard durations must equal durationSeconds. Copy the exact brief title to the closing shot.",
].join(" ");

export function createOpenAIPlanningProvider(
  model: string,
  onUsage?: OpenAIUsageListener,
): CreativeProvider {
  return {
    generateOutline(request, signal) {
      return requestStructuredOutput(
        model,
        {
          instructions,
          input: request,
          schema: schema.$defs.outline,
          name: "zimotion_creative_outline_v1",
          maxTokens: 6000,
        },
        signal,
        onUsage,
      );
    },
  };
}
