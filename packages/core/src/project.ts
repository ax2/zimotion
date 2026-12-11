import { createFrameClock } from "./clock.js";
import type { FrameContext } from "./clock.js";
import { createTimeline } from "./timeline.js";
import type { FrameRange } from "./timeline.js";
import {
  identifier,
  integer,
  objectWithKeys,
  projectDimensions,
  sceneSource,
} from "./project-fields.js";
import type { ProjectDimensions, SceneSource } from "./project-fields.js";
import { layeredTimeline, parseLayeredProject } from "./layered-project.js";
import type { ProjectV2 } from "./layered-project.js";

export interface Scene extends FrameRange, SceneSource {
  readonly id: string;
}
export interface ProjectV1 extends ProjectDimensions {
  readonly schemaVersion: 1;
  readonly scenes: readonly Scene[];
}
export type Project = ProjectV1 | ProjectV2;

export function parseProject<T extends { readonly schemaVersion: 1 }>(
  value: T,
): ProjectV1;
export function parseProject<T extends { readonly schemaVersion: 2 }>(
  value: T,
): ProjectV2;
export function parseProject(value: unknown): Project;
export function parseProject(value: unknown): Project {
  if (value && typeof value === "object" && "schemaVersion" in value) {
    if (value.schemaVersion === 2) return parseLayeredProject(value);
    if (value.schemaVersion !== 1)
      throw new TypeError("Unsupported schemaVersion; expected 1 or 2");
  }
  const input = objectWithKeys(value, "project", [
    "schemaVersion",
    "width",
    "height",
    "fps",
    "durationFrames",
    "scenes",
  ]);
  const dimensions = projectDimensions(input);
  const { durationFrames } = dimensions;
  if (!Array.isArray(input.scenes) || input.scenes.length === 0) {
    throw new TypeError("scenes must contain at least one scene");
  }

  const seen = new Set<string>();
  let nextFrame = 0;
  const scenes = Array.from(input.scenes, (value, index): Scene => {
    const path = `scenes[${index}]`;
    const record = objectWithKeys(value, path, [
      "id",
      "kind",
      "entry",
      "startFrame",
      "endFrame",
    ]);
    const id = identifier(record.id, path + ".id");
    if (seen.has(id)) throw new TypeError("Duplicate scene id: " + id);
    seen.add(id);
    const { kind, entry } = sceneSource(record, path);
    const start = integer(record.startFrame, path + ".startFrame", 0);
    const end = integer(record.endFrame, path + ".endFrame");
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
    ...dimensions,
    scenes: Object.freeze(scenes),
  });
}

export function createProjectTimeline(input: ProjectV1) {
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

// Each v1 scene occupied exactly one shot, with a source in-point of zero.
export function upgradeProject(input: ProjectV1): ProjectV2 {
  const project = parseProject(input);
  return parseLayeredProject({
    ...project,
    schemaVersion: 2,
    scenes: project.scenes.map(({ id, kind, entry, startFrame, endFrame }) => ({
      id,
      kind,
      entry,
      durationFrames: endFrame - startFrame,
    })),
    shots: project.scenes.map(({ id, startFrame, endFrame }) => ({
      id,
      scene: id,
      startFrame,
      endFrame,
      sourceStartFrame: 0,
    })),
  });
}

export function createLayerTimeline(input: Project) {
  const project =
    input.schemaVersion === 1
      ? upgradeProject(input)
      : parseLayeredProject(input);
  return layeredTimeline(project);
}
