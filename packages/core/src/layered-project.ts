import {
  parseShotTransition,
  planShotTransitions,
  type ShotTransition,
} from "./shot-transition.js";
import {
  compileComposite,
  type LayerComposite,
  type CompositeFrame,
} from "./composite.js";
import {
  captionsAt,
  parseCaptionTracks,
  type CaptionTrack,
} from "./captions.js";
import { parseAudio } from "./audio.js";
import type { AudioClip } from "./audio.js";
import { createFrameClock } from "./clock.js";
import type { FrameContext, ProgramInputs, ProjectOutput } from "./clock.js";
import { parseInputControls, type InputControls } from "./controls.js";
import { parseInputs, parseOutputs, selectedOutput } from "./outputs.js";
import type { ProgramOptions } from "./outputs.js";
import {
  identifier,
  integer,
  objectWithKeys,
  projectDimensions,
  sceneSource,
} from "./project-fields.js";
import type { ProjectDimensions, SceneSource } from "./project-fields.js";
import { createTimeline } from "./timeline.js";
import type { FrameRange } from "./timeline.js";

interface Placement extends FrameRange {
  readonly id: string;
  readonly scene: string;
  readonly sourceStartFrame: number;
}
export interface Shot extends Placement {
  readonly transition?: ShotTransition;
}
export interface Clip {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
export interface Layer extends Placement {
  readonly playback?: "hold";
  readonly clip?: Clip;
  readonly composite?: LayerComposite;
}
interface SceneDefinition {
  readonly id: string;
  readonly durationFrames: number;
}
export interface SourceScene extends SceneDefinition, SceneSource {}
export interface SceneGroup extends SceneDefinition {
  readonly kind: "group";
  readonly layers: readonly Layer[];
}
export interface ProjectV2 extends ProjectDimensions {
  readonly schemaVersion: 2;
  readonly audio?: readonly AudioClip[];
  readonly captions?: readonly CaptionTrack[];
  readonly inputs?: ProgramInputs;
  readonly controls?: InputControls;
  readonly outputs?: readonly ProjectOutput[];
  readonly selectedOutput?: string;
  readonly scenes: readonly (SourceScene | SceneGroup)[];
  readonly shots: readonly Shot[];
}

const extent: Clip = Object.freeze({ left: 0, top: 0, right: 1, bottom: 1 });
function readClip(value: unknown, path: string): Clip {
  const record = objectWithKeys(value, path, [
    "left",
    "top",
    "right",
    "bottom",
  ]);
  function edge(key: string) {
    const v = record[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1)
      throw new RangeError(path + "." + key + " must be between 0 and 1");
    return v;
  }
  const left = edge("left"),
    top = edge("top"),
    right = edge("right"),
    bottom = edge("bottom");
  if (left >= right || top >= bottom)
    throw new RangeError(path + " must have positive area");
  return Object.freeze({ left, top, right, bottom });
}

function namedItems<T extends { readonly id: string }>(
  value: unknown,
  path: string,
  parse: (item: unknown, path: string) => T,
): readonly T[] {
  if (!Array.isArray(value)) throw new TypeError(path + " must be an array");
  const ids = new Set<string>();
  return Object.freeze(
    Array.from(value, (item, index) => {
      const result = parse(item, path + "[" + index + "]");
      if (ids.has(result.id))
        throw new TypeError(path + " has duplicate id " + result.id);
      ids.add(result.id);
      return result;
    }),
  );
}

function placement(
  value: unknown,
  path: string,
  duration: number,
  layer: boolean,
): Layer & Shot {
  const input = objectWithKeys(
    value,
    path,
    ["id", "scene", "startFrame", "endFrame", "sourceStartFrame"],
    layer ? ["clip", "composite", "playback"] : ["transition"],
  );
  const id = identifier(input.id, path + ".id"),
    scene = identifier(input.scene, path + ".scene");
  const startFrame = integer(input.startFrame, path + ".startFrame", 0);
  const endFrame = integer(input.endFrame, path + ".endFrame");
  const sourceStartFrame = integer(
    input.sourceStartFrame,
    path + ".sourceStartFrame",
    0,
  );
  if (startFrame >= endFrame || endFrame > duration)
    throw new RangeError(path + " " + id + " exceeds the parent frame range");
  if (Object.hasOwn(input, "playback") && input.playback !== "hold")
    throw new TypeError(path + ".playback must be hold");
  return Object.freeze({
    id,
    scene,
    ...(input.playback === "hold" && { playback: "hold" as const }),
    ...(Object.hasOwn(input, "transition")
      ? {
          transition: parseShotTransition(
            input.transition,
            path + ".transition",
          ),
        }
      : {}),
    startFrame,
    endFrame,
    sourceStartFrame,
    ...(Object.hasOwn(input, "composite")
      ? {
          composite: compileComposite(input.composite, path + ".composite")
            .definition,
        }
      : {}),
    ...(Object.hasOwn(input, "clip")
      ? { clip: readClip(input.clip, path + ".clip") }
      : {}),
  });
}

export function parseLayeredProject(value: unknown): ProjectV2 {
  const input = objectWithKeys(
    value,
    "project v2",
    [
      "schemaVersion",
      "width",
      "height",
      "fps",
      "durationFrames",
      "scenes",
      "shots",
    ],
    ["inputs", "controls", "outputs", "selectedOutput", "audio", "captions"],
  );
  if (input.schemaVersion !== 2)
    throw new TypeError("Expected schemaVersion 2");
  const dimensions = projectDimensions(input);
  const scenes = namedItems(
    input.scenes,
    "scenes",
    (item, path): SourceScene | SceneGroup => {
      const group = Boolean(
        item &&
          typeof item === "object" &&
          "kind" in item &&
          item.kind === "group",
      );
      const record = objectWithKeys(item, path, [
        "id",
        "kind",
        "durationFrames",
        group ? "layers" : "entry",
      ]);
      const id = identifier(record.id, path + ".id"),
        durationFrames = integer(
          record.durationFrames,
          path + ".durationFrames",
        );
      if (group) {
        const layers = namedItems(
          record.layers,
          path + ".layers",
          (layer, at) => placement(layer, at, durationFrames, true),
        );
        return Object.freeze({ id, kind: "group", durationFrames, layers });
      }
      return Object.freeze({
        id,
        durationFrames,
        ...sceneSource(record, path),
      });
    },
  );
  const shots = namedItems(input.shots, "shots", (item, path) =>
    placement(item, path, dimensions.durationFrames, false),
  );
  const byId = new Map(scenes.map((scene) => [scene.id, scene]));
  function target(ref: Layer, parent: string) {
    const scene = byId.get(ref.scene);
    if (!scene)
      throw new TypeError(
        parent + "/" + ref.id + " references missing scene " + ref.scene,
      );
    if (
      ref.sourceStartFrame >
      scene.durationFrames -
        (ref.playback === "hold" ? 1 : ref.endFrame - ref.startFrame)
    )
      throw new RangeError(
        parent + "/" + ref.id + " exceeds source duration of " + scene.id,
      );
    return scene;
  }
  let next = 0;
  for (const shot of shots) {
    if (shot.startFrame !== next)
      throw new RangeError("Shot " + shot.id + " must start at frame " + next);
    target(shot, "shots");
    next = shot.endFrame;
  }
  if (next !== dimensions.durationFrames)
    throw new RangeError("shots must cover the entire project");
  const checked = new Map<string, number>(),
    visiting = new Set<string>();
  function visit(scene: SourceScene | SceneGroup): number {
    if (scene.kind !== "group") return 0;
    const done = checked.get(scene.id);
    if (done !== undefined) return done;
    if (visiting.has(scene.id))
      throw new TypeError(
        "Scene cycle: " + [...visiting, scene.id].join(" -> "),
      );
    visiting.add(scene.id);
    let depth = 0;
    for (const layer of scene.layers)
      depth = Math.max(
        depth,
        Number(!!layer.composite) + visit(target(layer, scene.id)),
      );
    if (depth > 8)
      throw new RangeError(
        "At most 8 isolated composite layers may be nested under " + scene.id,
      );
    visiting.delete(scene.id);
    checked.set(scene.id, depth);
    return depth;
  }
  for (const scene of scenes) visit(scene);
  for (const shot of shots)
    if (shot.transition && visit(byId.get(shot.scene)!) >= 8)
      throw new RangeError(
        "At most 8 isolated composite layers including transition for " +
          shot.id,
      );
  planShotTransitions({ scenes, shots });
  const captions = Object.hasOwn(input, "captions")
    ? parseCaptionTracks(input.captions, dimensions.durationFrames)
    : undefined;
  const audio = Object.hasOwn(input, "audio")
    ? parseAudio(input.audio, dimensions.fps, dimensions.durationFrames)
    : undefined;
  const inputs = Object.hasOwn(input, "inputs")
    ? parseInputs(input.inputs)
    : undefined;
  const controls = Object.hasOwn(input, "controls")
    ? parseInputControls(input.controls, inputs ?? {})
    : undefined;
  const outputs = Object.hasOwn(input, "outputs")
    ? parseOutputs(input.outputs, dimensions.durationFrames)
    : undefined;
  const selected = outputs?.find((o) => o.id === input.selectedOutput);
  if (
    Object.hasOwn(input, "selectedOutput") &&
    (!selected ||
      selected.width !== dimensions.width ||
      selected.height !== dimensions.height)
  )
    throw new TypeError(
      "selectedOutput must name a declared output with matching dimensions",
    );
  return Object.freeze({
    schemaVersion: 2,
    ...dimensions,
    scenes,
    shots,
    ...(captions && { captions }),
    ...(audio && { audio }),
    ...(inputs && { inputs }),
    ...(controls && { controls }),
    ...(outputs && { outputs }),
    ...(selected && { selectedOutput: selected.id }),
  });
}

export function selectProgramOutput(
  source: ProjectV2,
  options: ProgramOptions,
): ProjectV2 {
  const target =
    options.variant === undefined
      ? undefined
      : source.outputs?.find((o) => o.id === options.variant);
  if (!target && options.variant !== undefined)
    throw new RangeError("Unknown output: " + options.variant);
  return parseLayeredProject({
    ...source,
    ...(target && {
      selectedOutput: target.id,
      width: target.width,
      height: target.height,
    }),
    ...(options.inputs !== undefined && {
      inputs: parseInputs(options.inputs, source.inputs ?? {}),
    }),
  });
}

/** Outer to inner, one entry for each isolated layer. Clip is in parent space. */
export interface CompositeStep {
  readonly path: string;
  readonly clip: Clip;
  readonly effect: CompositeFrame;
}
export interface ActiveLayer {
  readonly stack?: readonly CompositeStep[];
  readonly path: string;
  readonly scene: SourceScene;
  readonly context: FrameContext;
  readonly clip: Clip;
}

export function layeredTimeline(project: ProjectV2) {
  const timeline = createTimeline(project.shots, project.durationFrames);
  const output = selectedOutput(project);
  const plans = planShotTransitions(project);
  const composites = new Map<Layer, ReturnType<typeof compileComposite>>();
  for (const { layers } of plans.values())
    for (const layer of layers)
      if (layer.composite)
        composites.set(layer, compileComposite(layer.composite));
  for (const scene of project.scenes)
    if (scene.kind === "group")
      for (const layer of scene.layers)
        if (layer.composite)
          composites.set(layer, compileComposite(layer.composite));
  const scenes = new Map(project.scenes.map((scene) => [scene.id, scene]));
  const clocks = new Map(
    project.scenes.map((scene) => [
      scene.id,
      createFrameClock(project.fps, scene.durationFrames),
    ]),
  );
  return {
    hasComposites: composites.size > 0,
    seek(frame: number) {
      const shot = timeline.at(frame)[0]!;
      const layers: ActiveLayer[] = [];
      const captions = project.captions && captionsAt(project.captions, frame);
      function expand(
        ref: Layer,
        parentFrame: number,
        path: string,
        clip: Clip,
        stack: readonly CompositeStep[] = [],
      ) {
        const scene = scenes.get(ref.scene)!;
        const local =
          ref.sourceStartFrame +
          (ref.playback === "hold" ? 0 : parentFrame - ref.startFrame);
        if (scene.kind !== "group") {
          layers.push({
            scene,
            path,
            clip,
            ...(stack.length && { stack }),
            context: {
              ...clocks.get(scene.id)!.seek(local),
              ...(captions && { captions }),
              ...(output && { output }),
              ...(project.inputs && { inputs: project.inputs }),
            },
          });
          return;
        }
        group(scene.layers, local, path, clip, stack);
      }
      function group(
        children: readonly Layer[],
        local: number,
        path: string,
        clip: Clip,
        stack: readonly CompositeStep[],
      ) {
        for (const layer of children) {
          if (local < layer.startFrame || local >= layer.endFrame) continue;
          const crop = layer.clip;
          const bounds = crop
            ? {
                left: Math.max(clip.left, crop.left),
                top: Math.max(clip.top, crop.top),
                right: Math.min(clip.right, crop.right),
                bottom: Math.min(clip.bottom, crop.bottom),
              }
            : clip;
          if (bounds.left >= bounds.right || bounds.top >= bounds.bottom)
            continue;
          const child = path + "/" + layer.id;
          const composite = composites.get(layer);
          if (!composite) {
            expand(layer, local, child, bounds, stack);
            continue;
          }
          const effect = composite.sample(
            local - layer.startFrame,
            project.width,
            project.height,
          );
          if (!effect.opacity || effect.reveal?.progress === 0) continue;
          expand(layer, local, child, extent, [
            ...stack,
            { path: child, clip: bounds, effect },
          ]);
        }
      }
      const plan = plans.get(shot.id);
      if (plan && frame < plan.summary.completeFrame)
        group(plan.layers, frame - shot.startFrame, plan.path, extent, []);
      else expand(shot, frame, shot.id, extent);
      return {
        shot,
        layers,
        ...(plan && { transition: plan.summary }),
        ...(captions && { captions }),
      };
    },
  };
}
