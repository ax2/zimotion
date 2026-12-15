import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { audioSampleAtFrame, audioSampleRate } from "../../core/src/audio.js";
import { mixerFor, writeWave } from "../../browser/src/audio.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject, publishGeneratedFile } from "./files.js";
import { openProject } from "./project.js";

export interface MixOptions {
  readonly start?: number;
  readonly end?: number;
  readonly maxSeconds?: number;
  readonly signal?: AbortSignal;
}

export async function mixProject(
  directory: string,
  output: string,
  options: MixOptions = {},
) {
  options.signal?.throwIfAborted();
  assertOutputOutsideProject(directory, output);
  if (extname(output).toLowerCase() !== ".wav")
    throw new TypeError("Choose a .wav output file");
  const { project, resources } = openProject(directory);
  const mixer = mixerFor(project, resources);
  if (!mixer)
    throw new AuthoringError(
      "AUDIO_MISSING",
      "zimotion.json",
      "This project has no audio",
      "Add at least one clip to audio in a v2 project.",
    );
  const { start = 0, end = project.durationFrames, maxSeconds } = options;
  const from = audioSampleAtFrame(start, project.fps),
    to = audioSampleAtFrame(end, project.fps);
  if (start >= end || end > project.durationFrames)
    throw new RangeError("Use a nonempty frame range within the project");
  if (
    maxSeconds !== undefined &&
    (!Number.isFinite(maxSeconds) || to - from > maxSeconds * audioSampleRate)
  )
    throw new AuthoringError(
      "MIX_LIMIT",
      directory,
      "Mix exceeds " + maxSeconds + " seconds",
      "Select a shorter start/end frame interval or run the local CLI for the full mix.",
    );
  let stats: Awaited<ReturnType<typeof writeWave>> | undefined;
  const path = await publishGeneratedFile(output, async (file) => {
    stats = await writeWave(mixer, file, from, to, options.signal);
    if ((await stat(file)).size !== 44 + stats.samples * 4)
      throw new Error("Incomplete WAV mix");
    options.signal?.throwIfAborted();
  });
  if (!stats) throw new Error("Missing WAV mix statistics");
  return {
    schemaVersion: 1 as const,
    path,
    startFrame: start,
    endFrame: end,
    startSample: from,
    endSample: to,
    ...stats,
  };
}
