import { basename, resolve } from "node:path";
import type { ProgramInputs } from "../../core/src/clock.js";
import type { InputControls } from "../../core/src/controls.js";
import { AuthoringError } from "./diagnostics.js";
import { authoredProject } from "./revision.js";
import { selectSnapshot } from "./project.js";

export interface InspectInputsOptions {
  readonly baseSha256?: string;
  readonly inputs?: ProgramInputs;
}

// Use one immutable source read for both a session description and all of
// its captures. Avoid re-reading a mutable project between these two steps.
export async function parameterSource(
  directory: string,
  options: InspectInputsOptions,
) {
  const { baseSha256, project, snapshot } = await authoredProject(
    directory,
    options.baseSha256,
  );
  if (project.schemaVersion !== 2)
    throw new AuthoringError(
      "INPUTS_REQUIRED",
      "zimotion.json",
      "Program inputs require project v2",
      "Use init --template program or page, or upgrade this project's manifest.",
    );
  const selected = selectSnapshot(
    snapshot,
    options.inputs === undefined ? {} : { inputs: options.inputs },
  ).project;
  if (selected.schemaVersion !== 2)
    throw new Error("Unexpected project version");
  const empty: ProgramInputs = {};
  const controls: InputControls = project.controls ?? {};
  const params = {
    schemaVersion: 1 as const,
    name: basename(resolve(directory)),
    baseSha256,
    fps: project.fps,
    durationFrames: project.durationFrames,
    width: project.width,
    height: project.height,
    defaults: project.inputs ?? empty,
    inputs: selected.inputs ?? empty,
    controls,
    outputs: project.outputs ?? [],
  };
  return { params, snapshot };
}

export type ProgramParameters = Awaited<
  ReturnType<typeof parameterSource>
>["params"];
export async function inspectInputs(
  directory: string,
  options: InspectInputsOptions = {},
): Promise<ProgramParameters> {
  return (await parameterSource(directory, options)).params;
}
