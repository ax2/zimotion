import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { waveHeader } from "../../browser/src/audio.js";
import { audioSampleAtFrame, audioSampleRate } from "../../core/src/audio.js";
import type { Fps } from "../../core/src/clock.js";
import type { ProjectV2 } from "../../core/src/layered-project.js";
import { readWave } from "../../core/src/pcm.js";
import type { Project } from "../../core/src/project.js";
import { assertAuthoringActive, AuthoringError } from "./diagnostics.js";
import { publishSources } from "./source-export.js";
import type { SpeechProvider } from "./speech.js";
import { parseStory } from "./story.js";

export interface NarrationOptions {
  readonly width?: number;
  readonly height?: number;
  readonly fps?: Fps;
  readonly template?: "program" | "page";
}

function invalid(message: string, where = "narration"): never {
  throw new AuthoringError(
    "NARRATION_INVALID",
    where,
    message,
    "Check dimensions, frame rate, script, recording order and 48 kHz PCM16 mono/stereo WAV files.",
  );
}

export function narrationSettings(options: NarrationOptions = {}) {
  const { width = 1920, height = 1080, template = "program" } = options;
  const { numerator, denominator } = options.fps ?? {
    numerator: 30,
    denominator: 1,
  };
  if (template !== "program" && template !== "page")
    invalid("Choose program or page");
  if (
    [width, height].some(
      (x) => !Number.isSafeInteger(x) || x < 2 || x % 2 || x > 8192,
    )
  )
    invalid("Use even video dimensions between 2 and 8192");
  if (
    [numerator, denominator].some(
      (x) => !Number.isSafeInteger(x) || x < 1 || x > 1_000_000,
    ) ||
    numerator < denominator ||
    numerator > 120 * denominator
  )
    invalid("Use 1–120 fps with positive integer parts up to 1000000");
  return { width, height, template, fps: { numerator, denominator } };
}

function stereo(bytes: Uint8Array, id: string, available: number) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 64 * 1024 * 1024)
    invalid("Expected at most 64 MiB of WAV audio", id);
  let wave: ReturnType<typeof readWave>;
  try {
    wave = readWave(bytes);
  } catch (error) {
    return invalid((error as Error).message, id);
  }
  if (wave.samples > available) invalid("Voice track exceeds five minutes", id);
  const result = Buffer.allocUnsafe(wave.samples * 4);
  let peak = 0;
  for (let i = 0; i < wave.samples; i++) {
    const left = wave.read(i, 0) * 32768,
      right = wave.read(i, 1) * 32768;
    peak = Math.max(peak, Math.abs(left), Math.abs(right));
    result.writeInt16LE(left, i * 4);
    result.writeInt16LE(right, i * 4 + 2);
  }
  if (!peak) invalid("The recording contains only digital silence", id);
  return result;
}

const json = (value: unknown) =>
  Buffer.from(JSON.stringify(value, null, 2) + "\n");
const wavPath = "assets/narration.wav";

export async function narrateStory(
  value: unknown,
  destination: string,
  provider: SpeechProvider,
  options: NarrationOptions = {},
  signal?: AbortSignal,
) {
  assertAuthoringActive(signal);
  const { script } = parseStory(value);
  const { width, height, template, fps } = narrationSettings(options);
  const { source, license, clips } = provider;
  if (
    [source, license].some(
      (s) =>
        typeof s !== "string" ||
        !s.trim() ||
        s.length > 1024 ||
        s.includes("\0"),
    )
  )
    invalid("Provide the recording source and license");
  if (clips !== undefined && clips !== script.segments.length)
    invalid("Supply exactly one clip per segment in script order");
  if (lstatSync(destination, { throwIfNoEntry: false }))
    throw new AuthoringError(
      "OUTPUT_EXISTS",
      destination,
      "Narration destination exists",
      "Use a new directory.",
    );
  const blocks: Buffer[] = [];
  let samples = 0,
    durationFrames = 0;
  const timing = [];
  for (const [index, { id, narration }] of script.segments.entries()) {
    assertAuthoringActive(signal);
    const bytes = await provider.speak(
      { id, index, language: script.language, text: narration },
      signal,
    );
    assertAuthoringActive(signal);
    const block = stereo(bytes, id, 300 * audioSampleRate - samples);
    blocks.push(block);
    const startFrame = durationFrames,
      startSample = samples;
    samples += block.length / 4;
    // Cut at the nearest global frame. Keep the final partial frame, including
    // its real audio. Rounding each sentence independently would drift.
    const scale = audioSampleRate * fps.denominator;
    durationFrames = Math.floor((samples * fps.numerator + scale / 2) / scale);
    if (
      index === script.segments.length - 1 &&
      audioSampleAtFrame(durationFrames, fps) < samples
    )
      durationFrames++;
    if (durationFrames <= startFrame)
      invalid(
        "Adjacent voice boundaries collapse at this frame rate. Combine short phrases.",
        id,
      );
    timing.push({
      id,
      startSample,
      endSample: samples,
      startFrame,
      endFrame: durationFrames,
    });
  }
  const padded = audioSampleAtFrame(durationFrames, fps);
  const wave = Buffer.concat([
    waveHeader(padded),
    ...blocks,
    Buffer.alloc((padded - samples) * 4),
  ]);
  const frame = Math.floor(durationFrames / 2);
  const html = template === "page";
  const file = html ? "scenes/main.html" : "scenes/main.ts";
  const project: ProjectV2 = {
    schemaVersion: 2,
    width,
    height,
    fps,
    durationFrames,
    inputs: { title: script.title },
    outputs: [
      { id: "film", kind: "video", width, height, frame },
      { id: "wide", kind: "image", width: 1880, height: 800, frame },
      { id: "square", kind: "image", width: 1080, height: 1080, frame },
    ],
    scenes: [
      {
        id: "main",
        kind: html ? "html" : "typescript",
        entry: html ? file : "scenes/main.js",
        durationFrames,
      },
    ],
    shots: timing.map(({ id, startFrame, endFrame }) => ({
      id,
      scene: "main",
      startFrame,
      endFrame,
      sourceStartFrame: startFrame,
    })),
    audio: [
      {
        id: "voice",
        startFrame: 0,
        endFrame: durationFrames,
        source: { kind: "wav", path: wavPath },
      },
    ],
    captions: [
      {
        id: "speech",
        language: script.language,
        mode: "scene",
        cues: timing.map(({ startFrame, endFrame }, i) => ({
          startFrame,
          endFrame,
          text: script.segments[i]!.narration,
        })),
      },
    ],
  };
  const asset = {
    id: "voice",
    path: wavPath,
    mimeType: "audio/wav",
    sha256: createHash("sha256").update(wave).digest("hex"),
    source,
    license,
  };
  const starter = await readFile(
    new URL(
      "../../../../packages/application/templates/narration/" + file,
      import.meta.url,
    ),
  );
  const files = new Map([
    ["zimotion.json", json(project)],
    [file, starter],
    ["assets/manifest.json", json({ schemaVersion: 1, assets: [asset] })],
    [wavPath, wave],
  ]);
  const result = await publishSources(
    destination,
    files,
    false,
    undefined,
    undefined,
    signal,
  );
  return {
    ...result,
    status: "timed" as const,
    file,
    durationFrames,
    fps,
    timing,
    samples,
    padding: padded - samples,
    sampleRate: audioSampleRate,
    voice: asset,
    next: "Use context with this story and scene file to author the visuals. Review the program before running it.",
  };
}

// Only pass the selected creative directions and actual clock to the second
// author. The source article, quotations, paths and audio stay local.
export function matchStory(project: Project, value: unknown) {
  const { script } = parseStory(value);
  const mismatch = () =>
    new AuthoringError(
      "STORY_MISMATCH",
      "story",
      "The script does not match this project's speech track and shots",
      "Use its matching script or rebuild timing with narrate.",
    );
  if (project.schemaVersion !== 2) throw mismatch();
  const track = project.captions?.find((t) => t.id === "speech");
  if (
    !track ||
    track.language !== script.language ||
    track.cues.length !== script.segments.length ||
    project.shots.length !== script.segments.length
  )
    throw mismatch();
  script.segments.forEach(({ id, narration }, i) => {
    const shot = project.shots[i]!,
      cue = track.cues[i]!;
    if (
      id !== shot.id ||
      cue.text !== narration ||
      cue.startFrame !== shot.startFrame ||
      cue.endFrame !== shot.endFrame
    )
      throw mismatch();
  });
  return { script, track, project };
}

export function storyContext(base: Project, value: unknown) {
  const { script, project, track } = matchStory(base, value);
  const segments = script.segments.map(({ id, narration, visual }, i) => {
    const shot = project.shots[i]!;
    return {
      id,
      narration,
      visual,
      startFrame: shot.startFrame,
      endFrame: shot.endFrame,
    };
  });
  return {
    title: script.title,
    language: script.language,
    direction: script.direction,
    fps: project.fps,
    durationFrames: project.durationFrames,
    outputs: project.outputs,
    captionMode: track.mode,
    segments,
  };
}
