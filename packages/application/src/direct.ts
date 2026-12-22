import { mkdir, rmdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { assertAuthoringActive, AuthoringError } from "./diagnostics.js";
import { publishFile } from "./files.js";
import {
  narrateStory,
  narrationSettings,
  type NarrationOptions,
} from "./narration.js";
import { draftProgram, type ProgramProvider } from "./program-assistance.js";
import type { SpeechProvider } from "./speech.js";
import { createStory, prepareStory, type StoryProvider } from "./story.js";

export interface DirectionProviders {
  readonly writer: StoryProvider;
  readonly production?: {
    readonly speech: SpeechProvider;
    readonly artist: ProgramProvider;
    readonly repairOnce?: boolean;
  };
}

// Each successful stage stands on its own. A later failure must not lose
// a paid script or a measured voice track, nor publish an unverified draft.
export async function directStory(
  value: unknown,
  directory: string,
  providers: DirectionProviders,
  options: NarrationOptions = {},
  signal?: AbortSignal,
) {
  assertAuthoringActive(signal);
  const { request } = prepareStory(value);
  const settings = narrationSettings(options);
  const repairOnce = providers.production?.repairOnce === true;
  if (repairOnce && settings.template !== "program")
    throw new AuthoringError(
      "PROGRAM_BRIEF",
      "template",
      "Compiler repair requires a TypeScript program",
      "Use --template program or omit --repair-once for an HTML page.",
    );
  const root = resolve(directory);
  const file = join(root, "story.json");
  await mkdir(dirname(root), { recursive: true });
  try {
    await mkdir(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw new AuthoringError(
        "OUTPUT_EXISTS",
        root,
        "Creative destination exists",
        "Choose a new directory.",
      );
    throw error;
  }
  let saved = false;
  try {
    const story = await createStory(request, providers.writer, signal);
    await publishFile(file, JSON.stringify(story, null, 2) + "\n");
    saved = true;
    const result = { schemaVersion: 1 as const, directory: root, story: file };
    if (!providers.production)
      return {
        ...result,
        status: "script" as const,
        next: "Review story.json. Supply recorded clips or select local synthesis with narrate.",
      };
    const { speech, artist } = providers.production;
    const timed = await narrateStory(
      story,
      join(root, "timed.zim"),
      speech,
      settings,
      signal,
    );
    const draft = await draftProgram(
      timed.directory,
      join(root, "draft.zim"),
      {
        story,
        instruction: story.request.instruction,
        files: [timed.file],
        repairOnce,
      },
      artist,
      signal,
    );
    return { ...result, status: draft.status, timed, draft };
  } finally {
    if (!saved)
      await rmdir(root).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOTEMPTY" && error.code !== "ENOENT") throw error;
      });
  }
}
