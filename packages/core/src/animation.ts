import { assertFrameCount } from "./clock.js";

export interface Keyframe {
  readonly frame: number;
  readonly value: number;
}

const easingFunctions = {
  linear: (t: number) => t,
  "ease-in": (t: number) => t * t,
  "ease-out": (t: number) => 1 - (1 - t) * (1 - t),
  "ease-in-out": (t: number) =>
    t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t),
};

export type Easing = keyof typeof easingFunctions;

export function isEasing(value: unknown): value is Easing {
  return typeof value === "string" && Object.hasOwn(easingFunctions, value);
}

export function createAnimation(
  keyframes: readonly Keyframe[],
  easing: Easing = "linear",
) {
  if (!isEasing(easing)) {
    throw new RangeError(`Unknown easing: ${easing}`);
  }
  const ease = easingFunctions[easing];
  let lastFrame = -1;
  const points = keyframes.map(({ frame, value }) => {
    assertFrameCount(frame, "keyframe.frame");
    if (frame <= lastFrame || !Number.isFinite(value)) {
      throw new RangeError(
        "Keyframes must have strictly increasing frames and finite values",
      );
    }
    lastFrame = frame;
    return { frame, value };
  });
  const first = points[0];
  if (!first) {
    throw new RangeError("At least one keyframe is required");
  }
  const subsequent = points.slice(1);

  return {
    evaluate(frame: number): number {
      assertFrameCount(frame, "frame");
      if (frame <= first.frame) return first.value;
      let previous = first;
      for (const next of subsequent) {
        if (frame <= next.frame) {
          const progress = ease(
            (frame - previous.frame) / (next.frame - previous.frame),
          );
          return previous.value * (1 - progress) + next.value * progress;
        }
        previous = next;
      }
      return previous.value;
    },
  };
}
