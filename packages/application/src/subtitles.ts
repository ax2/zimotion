import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { extname } from "node:path";
import type { Fps } from "../../core/src/clock.js";
import {
  parseCaptionTracks,
  type CaptionTrack,
} from "../../core/src/captions.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject, publishFile, parseJson } from "./files.js";
import { authoredProject } from "./revision.js";
import { publishSources } from "./source-export.js";
import {
  parseSubtitleText,
  serializeSubtitleText,
  type SubtitleFormat,
} from "./subtitle-text.js";

export interface CaptionOptions {
  readonly id: string;
  readonly baseSha256?: string;
}
export interface ImportCaptionOptions extends CaptionOptions {
  readonly language?: string;
  readonly mode?: CaptionTrack["mode"];
}
const digest = (contents: Buffer | string) =>
  createHash("sha256").update(contents).digest("hex");
const maxBytes = 4 * 1024 * 1024;

function invalid(location: string, reason: string, cause?: unknown): never {
  throw new AuthoringError(
    "CAPTION_INVALID",
    location,
    reason,
    "Use a UTF-8 .srt or .vtt file, one unstyled track per id, distinct cues within the project and a new destination.",
    { cause },
  );
}

function format(path: string): SubtitleFormat {
  const ext = extname(path).slice(1).toLowerCase();
  if (ext !== "srt" && ext !== "vtt") invalid(path, "Expected .srt or .vtt");
  return ext;
}

export function captionSummary({ id, mode, language, cues }: CaptionTrack) {
  return {
    id,
    mode,
    ...(language && { language }),
    cues: cues.length,
    startFrame: cues[0]!.startFrame,
    endFrame: cues.at(-1)!.endFrame,
    timedCues: cues.filter((item) => item.words !== undefined).length,
  };
}

export async function importCaptions(
  directory: string,
  input: string,
  destination: string,
  options: ImportCaptionOptions,
) {
  assertOutputOutsideProject(directory, destination);
  const type = format(input);
  const { project, files, baseSha256 } = await authoredProject(
    directory,
    options.baseSha256,
  );
  if (project.schemaVersion !== 2)
    invalid(directory, "Caption tracks require project v2");
  const info = await lstat(input);
  if (!info.isFile() || info.size < 1 || info.size > maxBytes)
    invalid(input, "Expected a regular file of 1 byte to 4 MiB");
  const bytes = await readFile(input);
  if (bytes.length !== info.size) invalid(input, "File changed while reading");
  let tracks: readonly CaptionTrack[];
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const cues = parseSubtitleText(text, type, project.fps);
    const track = {
      id: options.id,
      mode: options.mode === undefined ? "overlay" : options.mode,
      ...(options.language !== undefined && { language: options.language }),
      cues,
    };
    tracks = parseCaptionTracks(
      [...(project.captions ?? []), track],
      project.durationFrames,
    );
  } catch (error) {
    invalid(input, String(error), error);
  }
  // Preserve authored omissions and order outside the new tracks.
  const file = "zimotion.json";
  const original = parseJson(files.get(file)!, file) as Record<string, unknown>;
  files.set(
    file,
    Buffer.from(
      JSON.stringify({ ...original, captions: tracks }, null, 2) + "\n",
    ),
  );
  const result = await publishSources(destination, files, false, undefined, [
    file,
  ]);
  return {
    ...result,
    baseSha256,
    format: type,
    inputSha256: digest(bytes),
    track: captionSummary(tracks.at(-1)!),
  };
}

export function captionText(
  track: CaptionTrack,
  type: SubtitleFormat,
  fps: Fps,
  output: string,
) {
  let text: string;
  try {
    text = serializeSubtitleText(track, type, fps);
  } catch (error) {
    invalid(output, String(error), error);
  }
  if (Buffer.byteLength(text) > maxBytes)
    invalid(output, "Export would exceed the 4 MiB import limit");
  return text;
}

export async function exportCaptions(
  directory: string,
  output: string,
  options: CaptionOptions,
) {
  assertOutputOutsideProject(directory, output);
  const type = format(output);
  const { project, baseSha256 } = await authoredProject(
    directory,
    options.baseSha256,
  );
  const track =
    project.schemaVersion === 2
      ? project.captions?.find((item) => item.id === options.id)
      : undefined;
  if (!track) invalid("id", "Unknown caption track. Use check to list tracks.");
  const text = captionText(track, type, project.fps, output);
  const bytes = Buffer.byteLength(text);
  const path = await publishFile(output, text);
  const summary = captionSummary(track);
  return {
    schemaVersion: 1 as const,
    baseSha256,
    track: summary,
    format: type,
    wordTimingsOmitted: type === "srt" ? summary.timedCues : 0,
    path,
    bytes,
    sha256: digest(text),
  };
}
