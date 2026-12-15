import { assertFrameCount } from "./clock.js";
import type { Fps } from "./clock.js";
import { isProjectFilePath } from "./assets.js";
import { identifier, integer, objectWithKeys } from "./validation.js";

export const audioSampleRate = 48000;
export type AudioSource =
  | {
      readonly kind: "wav";
      readonly path: string;
      readonly startSample?: number;
    }
  | {
      readonly kind: "tone";
      readonly frequency: number;
      readonly endFrequency?: number;
    }
  | { readonly kind: "noise"; readonly seed: string };
export interface AudioClip {
  readonly id: string;
  readonly startFrame: number;
  readonly endFrame: number;
  readonly source: AudioSource;
  readonly gain?: number;
  readonly pan?: number;
  readonly fadeInFrames?: number;
  readonly fadeOutFrames?: number;
}
export interface AudioProgram {
  readonly fps: Fps;
  readonly durationFrames: number;
  readonly audio: readonly AudioClip[];
}

// Always convert absolute positions, including the exclusive end. For example,
// at 30000/1001 fps consecutive intervals contain 1601 or 1602 sample pairs.
export function audioSampleAtFrame(frame: number, fps: Fps): number {
  assertFrameCount(frame, "frame");
  assertFrameCount(fps.numerator, "fps.numerator", 1);
  assertFrameCount(fps.denominator, "fps.denominator", 1);
  const divisor = BigInt(fps.numerator);
  const scaled =
    BigInt(frame) * BigInt(fps.denominator) * BigInt(audioSampleRate);
  const sample = Number((scaled + divisor / 2n) / divisor);
  assertFrameCount(sample, "sample");
  return sample;
}

function scalar(value: unknown, where: string, min: number, max: number) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max
  )
    throw new RangeError(where + " must be between " + min + " and " + max);
  return value;
}

function parseSource(value: unknown, where: string): AudioSource {
  if (!value || typeof value !== "object" || !("kind" in value))
    throw new TypeError(where + " needs a source kind");
  switch (value.kind) {
    case "wav": {
      const input = objectWithKeys(
        value,
        where,
        ["kind", "path"],
        ["startSample"],
      );
      if (typeof input.path !== "string" || !isProjectFilePath(input.path))
        throw new TypeError(where + ".path must be a project-relative asset");
      return Object.freeze({
        kind: "wav" as const,
        path: input.path,
        ...(Object.hasOwn(input, "startSample") && {
          startSample: integer(input.startSample, where + ".startSample", 0),
        }),
      });
    }
    case "tone": {
      const input = objectWithKeys(
        value,
        where,
        ["kind", "frequency"],
        ["endFrequency"],
      );
      return Object.freeze({
        kind: "tone" as const,
        frequency: scalar(input.frequency, where + ".frequency", 1, 22000),
        ...(Object.hasOwn(input, "endFrequency") && {
          endFrequency: scalar(
            input.endFrequency,
            where + ".endFrequency",
            1,
            22000,
          ),
        }),
      });
    }
    case "noise": {
      const { seed } = objectWithKeys(value, where, ["kind", "seed"]);
      if (typeof seed !== "string" || !seed.trim() || [...seed].length > 128)
        throw new TypeError(where + ".seed must contain 1..128 characters");
      return Object.freeze({ kind: "noise" as const, seed });
    }
    default:
      throw new TypeError(where + ".kind must be wav, tone or noise");
  }
}

export function parseAudio(
  value: unknown,
  fps: Fps,
  durationFrames: number,
): readonly AudioClip[] {
  if (!Array.isArray(value) || !value.length || value.length > 4096)
    throw new TypeError("audio must contain 1..4096 clips");
  const samples = audioSampleAtFrame(durationFrames, fps);
  if (BigInt(fps.numerator) > BigInt(audioSampleRate) * BigInt(fps.denominator))
    throw new RangeError("audio needs at least one sample per frame");
  if (samples * 4 + 36 > 0xffffffff)
    throw new RangeError("audio exceeds the RIFF size limit");
  const ids = new Set<string>();
  const clips = Array.from(value, (clip, index): AudioClip => {
    const where = "audio[" + index + "]";
    const input = objectWithKeys(
      clip,
      where,
      ["id", "startFrame", "endFrame", "source"],
      ["gain", "pan", "fadeInFrames", "fadeOutFrames"],
    );
    const id = identifier(input.id, where + ".id");
    if (ids.has(id)) throw new TypeError("Duplicate audio clip id " + id);
    ids.add(id);
    const startFrame = integer(input.startFrame, where + ".startFrame", 0);
    const endFrame = integer(input.endFrame, where + ".endFrame");
    if (startFrame >= endFrame || endFrame > durationFrames)
      throw new RangeError(
        where + " must occupy a nonempty range within the project",
      );
    const fadeInFrames = Object.hasOwn(input, "fadeInFrames")
      ? integer(input.fadeInFrames, where + ".fadeInFrames", 0)
      : undefined;
    const fadeOutFrames = Object.hasOwn(input, "fadeOutFrames")
      ? integer(input.fadeOutFrames, where + ".fadeOutFrames", 0)
      : undefined;
    if ((fadeInFrames ?? 0) + (fadeOutFrames ?? 0) > endFrame - startFrame)
      throw new RangeError(where + " fades exceed the clip duration");
    return Object.freeze({
      id,
      startFrame,
      endFrame,
      source: parseSource(input.source, where + ".source"),
      ...(Object.hasOwn(input, "gain") && {
        gain: scalar(input.gain, where + ".gain", 0, 16),
      }),
      ...(Object.hasOwn(input, "pan") && {
        pan: scalar(input.pan, where + ".pan", -1, 1),
      }),
      ...(fadeInFrames !== undefined && { fadeInFrames }),
      ...(fadeOutFrames !== undefined && { fadeOutFrames }),
    });
  });
  return Object.freeze(clips);
}

export function audioTimeline({ fps, durationFrames, audio }: AudioProgram) {
  const at = (frame: number) => audioSampleAtFrame(frame, fps);
  return {
    sampleRate: audioSampleRate,
    samples: at(durationFrames),
    clips: audio.map(({ id, startFrame, endFrame }) => ({
      id,
      startFrame,
      endFrame,
      startSample: at(startFrame),
      endSample: at(endFrame),
    })),
  };
}
