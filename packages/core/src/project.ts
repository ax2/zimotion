import { createFrameClock } from "./clock.js";
import type { Fps, FrameContext } from "./clock.js";
import { createTimeline } from "./timeline.js";
import type { FrameRange } from "./timeline.js";

export interface Scene extends FrameRange {
  readonly id: string;
  readonly kind: "html" | "typescript";
  readonly entry: string;
}

export interface Project {
  readonly schemaVersion: 1;
  readonly width: number;
  readonly height: number;
  readonly fps: Fps;
  readonly durationFrames: number;
  readonly scenes: readonly Scene[];
}

function objectWithKeys(value: unknown, path: string, keys: readonly string[]) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object`);
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!keys.includes(key))
      throw new TypeError(`${path}.${key} is not supported in v1`);
  }
  for (const key of keys) {
    if (!Object.hasOwn(record, key))
      throw new TypeError(`${path}.${key} is required`);
  }
  return record;
}

function integer(value: unknown, path: string, minimum = 1): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum
  ) {
    throw new RangeError(`${path} must be a safe integer >= ${minimum}`);
  }
  return value;
}

export function parseProject(value: unknown): Project {
  const input = objectWithKeys(value, "project", [
    "schemaVersion",
    "width",
    "height",
    "fps",
    "durationFrames",
    "scenes",
  ]);
  if (input.schemaVersion !== 1)
    throw new TypeError("Unsupported schemaVersion; expected 1");
  const width = integer(input.width, "width");
  const height = integer(input.height, "height");
  const durationFrames = integer(input.durationFrames, "durationFrames");
  const rate = objectWithKeys(input.fps, "fps", ["numerator", "denominator"]);
  const fps = {
    numerator: integer(rate.numerator, "fps.numerator"),
    denominator: integer(rate.denominator, "fps.denominator"),
  };
  if (!Array.isArray(input.scenes) || input.scenes.length === 0) {
    throw new TypeError("scenes must contain at least one scene");
  }

  const seen = new Set<string>();
  let nextFrame = 0;
  const scenes = Array.from(input.scenes, (value, index): Scene => {
    const path = `scenes[${index}]`;
    const { id, kind, entry, startFrame, endFrame } = objectWithKeys(
      value,
      path,
      ["id", "kind", "entry", "startFrame", "endFrame"],
    );
    if (typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(id)) {
      throw new TypeError(`${path}.id is invalid`);
    }
    if (seen.has(id)) throw new TypeError(`Duplicate scene id: ${id}`);
    seen.add(id);
    if (kind !== "html" && kind !== "typescript") {
      throw new TypeError(`${path}.kind must be html or typescript`);
    }
    if (
      typeof entry !== "string" ||
      !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+$/u.test(
        entry,
      ) ||
      !(kind === "html" ? entry.endsWith(".html") : /\.m?js$/u.test(entry))
    ) {
      throw new TypeError(
        `${path}.entry must be a project-relative ${kind} entry`,
      );
    }
    const start = integer(startFrame, `${path}.startFrame`, 0);
    const end = integer(endFrame, `${path}.endFrame`);
    if (start !== nextFrame || end <= start || end > durationFrames) {
      throw new RangeError(
        `${path} must extend the contiguous timeline at frame ${nextFrame}`,
      );
    }
    nextFrame = end;
    return Object.freeze({ id, kind, entry, startFrame: start, endFrame: end });
  });
  if (nextFrame !== durationFrames) {
    throw new RangeError("scenes must cover [0, durationFrames)");
  }
  return Object.freeze({
    schemaVersion: 1,
    width,
    height,
    durationFrames,
    fps: Object.freeze(fps),
    scenes: Object.freeze(scenes),
  });
}

export function createProjectTimeline(input: Project) {
  const project = parseProject(input);
  const clock = createFrameClock(project.fps, project.durationFrames);
  const timeline = createTimeline(project.scenes, project.durationFrames);
  const sceneClocks = new Map(
    project.scenes.map((scene) => [
      scene.id,
      createFrameClock(project.fps, scene.endFrame - scene.startFrame),
    ]),
  );

  return {
    seek(frame: number): { scene: Scene; context: FrameContext } {
      clock.seek(frame);
      const scene = timeline.at(frame)[0];
      if (!scene) throw new RangeError(`No scene at frame ${frame}`);
      const sceneClock = sceneClocks.get(scene.id);
      if (!sceneClock) throw new RangeError(`No clock for scene ${scene.id}`);
      return { scene, context: sceneClock.seek(frame - scene.startFrame) };
    },
  };
}
