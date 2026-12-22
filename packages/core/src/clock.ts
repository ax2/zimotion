export interface Fps {
  readonly numerator: number;
  readonly denominator: number;
}

export type ProgramInputs = Readonly<Record<string, string | number | boolean>>;
export interface ProjectOutput {
  readonly id: string;
  readonly kind: "image" | "video";
  readonly width: number;
  readonly height: number;
  readonly frame: number;
}

export interface FrameAudio {
  readonly globalFrame: number;
  readonly startSample: number;
  readonly endSample: number;
  readonly peak: number;
  readonly rms: number;
  readonly cues: readonly {
    readonly id: string;
    readonly frame: number;
    readonly durationFrames: number;
  }[];
}

export interface FrameCaption {
  readonly track: string;
  readonly mode: "overlay" | "scene";
  readonly language?: string;
  readonly index: number;
  readonly text: string;
  readonly frame: number;
  readonly durationFrames: number;
  readonly word?: {
    readonly index: number;
    readonly text: string;
    readonly before: string;
    readonly after: string;
    readonly frame: number;
    readonly durationFrames: number;
  };
}

export interface FrameCaptions {
  readonly globalFrame: number;
  readonly cues: readonly FrameCaption[];
}

export interface FrameContext {
  readonly captions?: FrameCaptions;
  readonly audio?: FrameAudio;
  readonly inputs?: ProgramInputs;
  readonly output?: ProjectOutput;
  readonly frame: number;
  readonly fpsNumerator: number;
  readonly fpsDenominator: number;
  readonly timeSeconds: number;
  readonly durationFrames: number;
  random(seed: string): number;
}

export function assertFrameCount(
  value: number,
  name: string,
  minimum = 0,
): void {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be a safe integer >= ${minimum}`);
  }
}

/**
 * Reuse discrete design frames on one caption track after retiming.
 * Pass the original strictly increasing [start, ...ends] once. For each
 * active cue its zero-based index selects a half-open design interval.
 * Both ends are preserved, rounding ties forward. A single frame maps to
 * the start. Handle gaps and still layouts separately in the scene.
 */
export function createCueMap(
  boundaries: readonly number[],
): (cue: Pick<FrameCaption, "index" | "frame" | "durationFrames">) => number {
  if (!Array.isArray(boundaries) || boundaries.length < 2)
    throw new RangeError("Expected at least two design frame boundaries");
  const cuts: readonly number[] = [...boundaries];
  for (let i = 0; i < cuts.length; i++)
    assertFrameCount(cuts[i]!, `boundaries[${i}]`, i ? cuts[i - 1]! + 1 : 0);

  return ({ index, frame, durationFrames }) => {
    assertFrameCount(index, "cue.index");
    assertFrameCount(frame, "cue.frame");
    assertFrameCount(durationFrames, "cue.durationFrames", 1);
    if (index >= cuts.length - 1)
      throw new RangeError(`No design interval for cue ${index}`);
    if (frame >= durationFrames)
      throw new RangeError(
        `cue.frame ${frame} is outside [0, ${durationFrames})`,
      );
    const start = cuts[index]!;
    const span = cuts[index + 1]! - start - 1;
    if (!span || durationFrames === 1) return start;
    // Integer products can exceed the safe range even for safe inputs.
    const size = BigInt(durationFrames - 1);
    return start + Number((BigInt(frame) * BigInt(span) + size / 2n) / size);
  };
}

export function createFrameClock(fps: Fps, durationFrames: number) {
  const { numerator, denominator } = fps;
  assertFrameCount(numerator, "fps.numerator", 1);
  assertFrameCount(denominator, "fps.denominator", 1);
  assertFrameCount(durationFrames, "durationFrames", 1);

  return {
    seek(frame: number): FrameContext {
      assertFrameCount(frame, "frame");
      if (frame >= durationFrames) {
        throw new RangeError(
          `frame ${frame} is outside [0, ${durationFrames})`,
        );
      }
      return {
        frame,
        fpsNumerator: numerator,
        fpsDenominator: denominator,
        timeSeconds: (frame * denominator) / numerator,
        durationFrames,
        random(seed) {
          return frameRandom(frame, seed);
        },
      };
    },
  };
}

// FNV-1a over UTF-16 code units. Frame and seed determine the result independently of calls.
export function frameRandom(frame: number, seed: string): number {
  const key = `${frame}:${seed}`;
  let hash = 0x811c9dc5;
  for (let offset = 0; offset < key.length; offset++) {
    hash = Math.imul(hash ^ key.charCodeAt(offset), 0x01000193);
  }
  return (hash >>> 0) / 0x100000000;
}
