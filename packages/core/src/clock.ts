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
