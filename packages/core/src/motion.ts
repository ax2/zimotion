import { createAnimation, isEasing } from "./animation.js";
import type { Easing, Keyframe } from "./animation.js";
import { assertFrameCount } from "./clock.js";
import { identifier, integer, objectWithKeys } from "./validation.js";

export type MotionClip =
  | {
      readonly kind: "keyframes";
      readonly points: readonly Keyframe[];
      readonly easing?: Easing;
    }
  | { readonly kind: "hold"; readonly frames: number; readonly value: number }
  | { readonly kind: "sequence"; readonly clips: readonly MotionClip[] }
  | {
      readonly kind: "repeat";
      readonly count: number;
      readonly clip: MotionClip;
    }
  | { readonly kind: "reverse"; readonly clip: MotionClip };

export interface MotionTrack {
  readonly id: string;
  readonly startFrame?: number;
  readonly count?: number;
  readonly staggerFrames?: number;
  readonly clip: MotionClip;
}
export interface MotionDocument {
  readonly schemaVersion: 1;
  readonly tracks: readonly MotionTrack[];
}
export interface Motion {
  readonly durationFrames: number;
  sample(id: string, frame: number, instance?: number): number;
}

interface CompiledClip {
  readonly durationFrames: number;
  evaluate(localFrame: number): number;
}

function list(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value) || !value.length)
    throw new TypeError(path + " must be a nonempty array");
  return value;
}
function finite(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new TypeError(path + " must be finite");
  return value;
}

function compileClip(
  value: unknown,
  path: string,
  ancestors: Set<object>,
): CompiledClip {
  if (!value || typeof value !== "object" || !("kind" in value))
    throw new TypeError(path + " requires a clip kind");
  if (ancestors.has(value))
    throw new TypeError(path + " contains a clip cycle");
  ancestors.add(value);
  try {
    switch (value.kind) {
      case "hold": {
        const input = objectWithKeys(value, path, ["kind", "frames", "value"]);
        const constant = finite(input.value, path + ".value");
        return {
          durationFrames: integer(input.frames, path + ".frames"),
          evaluate: () => constant,
        };
      }
      case "keyframes": {
        const input = objectWithKeys(
          value,
          path,
          ["kind", "points"],
          ["easing"],
        );
        const points = Array.from(
          list(input.points, path + ".points"),
          (point, i) => {
            const at = path + ".points[" + i + "]";
            const p = objectWithKeys(point, at, ["frame", "value"]);
            return {
              frame: integer(p.frame, at + ".frame", 0),
              value: finite(p.value, at + ".value"),
            };
          },
        );
        const { easing = "linear" } = input;
        if (!isEasing(easing))
          throw new TypeError(path + ".easing is unsupported");
        try {
          const { evaluate } = createAnimation(points, easing);
          return {
            durationFrames: integer(
              points[points.length - 1]!.frame + 1,
              path + ".durationFrames",
            ),
            evaluate,
          };
        } catch (error) {
          throw new RangeError(path + ": " + String(error), { cause: error });
        }
      }
      case "sequence": {
        const input = objectWithKeys(value, path, ["kind", "clips"]);
        let durationFrames = 0;
        const parts = Array.from(
          list(input.clips, path + ".clips"),
          (child, i) => {
            const clip = compileClip(
              child,
              path + ".clips[" + i + "]",
              ancestors,
            );
            const start = durationFrames;
            durationFrames = integer(
              start + clip.durationFrames,
              path + ".durationFrames",
            );
            return { start, clip };
          },
        );
        return {
          durationFrames,
          evaluate(frame) {
            // Find the last segment whose inclusive start is at or before frame.
            let lo = 0,
              hi = parts.length;
            while (lo + 1 < hi) {
              const mid = Math.floor((lo + hi) / 2);
              if (parts[mid]!.start <= frame) lo = mid;
              else hi = mid;
            }
            const part = parts[lo]!;
            return part.clip.evaluate(frame - part.start);
          },
        };
      }
      case "repeat":
      case "reverse": {
        const repeat = value.kind === "repeat";
        const input = objectWithKeys(
          value,
          path,
          repeat ? ["kind", "count", "clip"] : ["kind", "clip"],
        );
        const clip = compileClip(input.clip, path + ".clip", ancestors);
        if (!repeat)
          return {
            durationFrames: clip.durationFrames,
            evaluate: (frame) => clip.evaluate(clip.durationFrames - 1 - frame),
          };
        const count = integer(input.count, path + ".count");
        return {
          durationFrames: integer(
            count * clip.durationFrames,
            path + ".durationFrames",
          ),
          evaluate: (frame) => clip.evaluate(frame % clip.durationFrames),
        };
      }
      default:
        throw new TypeError(
          path + ".kind is unsupported: " + String(value.kind),
        );
    }
  } finally {
    ancestors.delete(value);
  }
}

export function compileMotion(value: unknown): Motion {
  const document = objectWithKeys(value, "motion", ["schemaVersion", "tracks"]);
  if (document.schemaVersion !== 1)
    throw new TypeError("motion.schemaVersion must be 1");
  const tracks = new Map<
    string,
    { start: number; count: number; stagger: number; clip: CompiledClip }
  >();
  let durationFrames = 0;
  for (const [index, track] of list(
    document.tracks,
    "motion.tracks",
  ).entries()) {
    const path = "motion.tracks[" + index + "]";
    const {
      id: rawId,
      clip: rawClip,
      startFrame = 0,
      count = 1,
      staggerFrames = 0,
    } = objectWithKeys(
      track,
      path,
      ["id", "clip"],
      ["startFrame", "count", "staggerFrames"],
    );
    const id = identifier(rawId, path + ".id");
    if (tracks.has(id)) throw new TypeError("Duplicate motion track " + id);
    const start = integer(startFrame, path + ".startFrame", 0),
      instances = integer(count, path + ".count"),
      stagger = integer(staggerFrames, path + ".staggerFrames", 0);
    const clip = compileClip(rawClip, path + " (" + id + ").clip", new Set());
    const end = integer(
      start + (instances - 1) * stagger + clip.durationFrames,
      path + ".durationFrames",
    );
    durationFrames = Math.max(durationFrames, end);
    tracks.set(id, { start, count: instances, stagger, clip });
  }
  return Object.freeze({
    durationFrames,
    sample(id: string, frame: number, instance = 0) {
      assertFrameCount(frame, "frame");
      const track = tracks.get(id);
      if (!track) throw new RangeError("Unknown motion track " + id);
      assertFrameCount(instance, "instance");
      if (instance >= track.count)
        throw new RangeError(
          id + " instance " + instance + " exceeds count " + track.count,
        );
      const local = frame - (track.start + instance * track.stagger);
      return track.clip.evaluate(
        Math.max(0, Math.min(local, track.clip.durationFrames - 1)),
      );
    },
  });
}
