import { assertFrameCount } from "./clock.js";

export interface FrameRange {
  readonly startFrame: number;
  readonly endFrame: number;
}

export function assertFrameRange(
  range: FrameRange,
  durationFrames: number,
): void {
  assertFrameCount(range.startFrame, "startFrame");
  assertFrameCount(range.endFrame, "endFrame", 1);
  if (range.endFrame <= range.startFrame || range.endFrame > durationFrames) {
    throw new RangeError(
      "Expected 0 <= startFrame < endFrame <= durationFrames",
    );
  }
}

export function containsFrame(range: FrameRange, frame: number): boolean {
  return range.startFrame <= frame && frame < range.endFrame;
}

export function createTimeline<T extends FrameRange>(
  entries: readonly T[],
  durationFrames: number,
) {
  assertFrameCount(durationFrames, "durationFrames", 1);
  const ranges = entries.map((entry) => {
    assertFrameRange(entry, durationFrames);
    return Object.freeze({ ...entry });
  });

  return {
    at(frame: number): readonly Readonly<T>[] {
      assertFrameCount(frame, "frame");
      if (frame >= durationFrames) {
        throw new RangeError(
          `frame ${frame} is outside [0, ${durationFrames})`,
        );
      }
      return ranges.filter((range) => containsFrame(range, frame));
    },
  };
}
