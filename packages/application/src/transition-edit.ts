import { isDeepStrictEqual } from "node:util";
import { parseProject, upgradeProject } from "../../core/src/project.js";
import {
  parseShotTransition,
  planShotTransitions,
  type ShotTransition,
} from "../../core/src/shot-transition.js";
import type { ProjectV2 } from "../../core/src/layered-project.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject, parseJson } from "./files.js";
import { authoredProject } from "./revision.js";
import { publishSources } from "./source-export.js";

export type ShotTransitionEdit = {
  readonly shot: string;
  readonly baseSha256?: string;
} & (ShotTransition | { readonly kind: "cut" });

function invalid(location: string, message: string, cause?: unknown): never {
  throw new AuthoringError(
    "TRANSITION_INVALID",
    location,
    message,
    "Select an incoming shot after the first. Choose cut with no options or an effect with 2 through the shot length in frames. Use auto if the previous source is short.",
    { cause },
  );
}

function changeTransition(source: ProjectV2, options: ShotTransitionEdit) {
  const { shot, baseSha256: _, ...spec } = options;
  const index = source.shots.findIndex((s) => s.id === shot);
  if (index < 0) invalid("shot", "Unknown shot " + shot);
  if (index === 0) invalid(shot, "The first shot has no preceding shot");
  const { transition: before, ...target } = source.shots[index]!;
  if (spec.kind === "cut" && Object.keys(spec).length !== 1)
    invalid(shot, "cut accepts no effect options");
  const after =
    spec.kind === "cut" ? undefined : parseShotTransition(spec, "transition");
  if (isDeepStrictEqual(before, after))
    invalid(shot, "Shot " + shot + " already has this transition");
  const shots = source.shots.slice();
  shots[index] = after ? { ...target, transition: after } : target;
  const project = parseProject({ ...source, shots });
  const plan = planShotTransitions(project).get(shot)?.summary;
  const startFrame = target.startFrame,
    endFrame =
      startFrame + (Math.max(before?.frames ?? 0, after?.frames ?? 0) - 1);
  const inspect = new Set([startFrame - 1, startFrame, endFrame]);
  for (const t of [before, after])
    if (t) {
      inspect.add(startFrame + Math.floor((t.frames - 1) / 2));
      inspect.add(startFrame + (t.frames - 1));
    }
  return {
    shots,
    receipt: {
      shot,
      before: before ?? null,
      after: after ?? null,
      ...(plan && { transition: plan }),
      changedRange: { startFrame, endFrame },
      reviewFrames: [...inspect].sort((a, b) => a - b),
    },
  };
}

/** Change a shot in a new project without running scene code or retiming audio. */
export async function setShotTransition(
  directory: string,
  destination: string,
  options: ShotTransitionEdit,
) {
  assertOutputOutsideProject(directory, destination);
  const { project, files, baseSha256 } = await authoredProject(
    directory,
    options.baseSha256,
  );
  const file = "zimotion.json";
  // Retain authored defaults and key order outside the selected shot.
  const source =
    project.schemaVersion === 1
      ? upgradeProject(project)
      : (parseJson(files.get(file)!, file) as ProjectV2);
  let change: ReturnType<typeof changeTransition>;
  try {
    change = changeTransition(source, options);
  } catch (error) {
    if (error instanceof AuthoringError) throw error;
    invalid(options.shot, String(error), error);
  }
  const { receipt, shots } = change;
  files.set(
    file,
    Buffer.from(JSON.stringify({ ...source, shots }, null, 2) + "\n"),
  );
  const result = await publishSources(destination, files, false, undefined, [
    file,
  ]);
  return {
    ...result,
    baseSha256,
    sourceVersion: project.schemaVersion,
    ...receipt,
  };
}
