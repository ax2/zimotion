import {
  transition,
  type TransitionKind,
  type TransitionOptions,
} from "./composite.js";
import type { Layer, Shot, ProjectV2 } from "./layered-project.js";
import { objectWithKeys } from "./validation.js";

export interface ShotTransition
  extends Pick<TransitionOptions, "easing" | "angle" | "feather"> {
  readonly kind: TransitionKind;
  /** Includes the first fully incoming frame. */
  readonly frames: number;
  /** How to sample the outgoing source while the new shot enters. */
  readonly tail?: "auto" | "continue" | "hold";
}

export function parseShotTransition(
  value: unknown,
  path: string,
): ShotTransition {
  const record = objectWithKeys(
    value,
    path,
    ["kind", "frames"],
    ["easing", "angle", "feather", "tail"],
  );
  const { kind, frames, easing, angle, feather, tail } = record;
  if (
    Object.hasOwn(record, "tail") &&
    tail !== "auto" &&
    tail !== "continue" &&
    tail !== "hold"
  )
    throw new TypeError(path + ".tail must be auto, continue or hold");
  // The same builder validates kind, frame count, easing and per-effect fields.
  // Fix attribute order even when a JSON caller sent keys in a different order.
  const definition = {
    kind,
    frames,
    ...(easing !== undefined && { easing }),
    ...(angle !== undefined && { angle: angle === 0 ? 0 : angle }),
    ...(feather !== undefined && { feather: feather === 0 ? 0 : feather }),
    ...(tail !== undefined && { tail }),
  } as ShotTransition;
  transition(definition.kind, definition.frames, definition);
  return Object.freeze(definition);
}

/** Return the temporary placements used at the start of each incoming shot. */
export function planShotTransitions({
  scenes,
  shots,
}: Pick<ProjectV2, "scenes" | "shots">) {
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  const plans = new Map<
    string,
    {
      readonly path: string;
      readonly layers: readonly Layer[];
      readonly summary: {
        readonly kind: TransitionKind;
        readonly previousShot: string;
        readonly startFrame: number;
        readonly endFrame: number;
        readonly completeFrame: number;
        readonly tail: "hold" | "continue";
        readonly requiredFrames: number;
        readonly availableFrames: number;
      };
    }
  >();
  for (const [i, shot] of shots.entries()) {
    const spec = shot.transition;
    if (!spec) continue;
    const previous: Shot | undefined = shots[i - 1];
    if (!previous)
      throw new RangeError(
        "Shot " + shot.id + " is the first shot and has no preceding shot",
      );
    if (spec.frames > shot.endFrame - shot.startFrame)
      throw new RangeError(
        "Transition for " +
          shot.id +
          " exceeds its " +
          (shot.endFrame - shot.startFrame) +
          " frames",
      );
    const out =
      previous.sourceStartFrame + (previous.endFrame - previous.startFrame);
    const requiredFrames = spec.frames - 1;
    const availableFrames = byId.get(previous.scene)!.durationFrames - out;
    const hold =
      spec.tail === "hold" ||
      (spec.tail !== "continue" && availableFrames < requiredFrames);
    if (!hold && availableFrames < requiredFrames)
      throw new RangeError(
        "Transition for " +
          shot.id +
          " needs " +
          requiredFrames +
          " extra source frames after " +
          previous.id +
          ", only " +
          availableFrames +
          " available. Use hold or auto.",
      );
    const span = { startFrame: 0, endFrame: requiredFrames };
    const from: Layer = {
      ...span,
      id: "from",
      scene: previous.scene,
      sourceStartFrame: hold ? out - 1 : out,
      ...(hold && { playback: "hold" as const }),
    };
    const to: Layer = {
      ...span,
      id: "to",
      scene: shot.scene,
      sourceStartFrame: shot.sourceStartFrame,
      composite: transition(spec.kind, spec.frames, spec),
    };
    plans.set(shot.id, {
      // The reserved segment can never alias a user layer when the shot returns
      // to its normal path at the end of the transition.
      path: shot.id + "/$transition",
      layers: [from, to],
      // seek exposes this summary and also relies on its boundary on later frames.
      summary: Object.freeze({
        kind: spec.kind,
        previousShot: previous.id,
        startFrame: shot.startFrame,
        endFrame: shot.startFrame + spec.frames,
        completeFrame: shot.startFrame + requiredFrames,
        tail: hold ? "hold" : "continue",
        requiredFrames,
        availableFrames,
      }),
    });
  }
  return plans;
}
