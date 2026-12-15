import { integer, objectWithKeys } from "./validation.js";
import type { ProjectOutput, ProgramInputs } from "./clock.js";
import type { ProjectV2 } from "./layered-project.js";

export interface ProgramOptions {
  readonly variant?: string;
  readonly inputs?: ProgramInputs;
}

// Inputs are small JSON data sent to every frame. Large data belongs in assets.
export function parseInputs(
  value: unknown,
  defaults?: ProgramInputs,
): ProgramInputs {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (Object.getPrototypeOf(value) !== Object.prototype &&
      Object.getPrototypeOf(value) !== null)
  )
    throw new TypeError("inputs must be a plain object");
  const entries = Object.entries(value);
  if (entries.length > 64) throw new RangeError("Expected at most 64 inputs");
  const result: Record<string, number | string | boolean> = { ...defaults };
  for (const [id, item] of entries) {
    if (
      !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(id) ||
      id === "constructor" ||
      id === "prototype"
    )
      throw new TypeError("Invalid input name: " + id);
    if (
      typeof item !== "string" &&
      typeof item !== "boolean" &&
      !(typeof item === "number" && Number.isFinite(item))
    )
      throw new TypeError(
        "inputs." + id + " must be a string, finite number or boolean",
      );
    if (typeof item === "string" && [...item].length > 4096)
      throw new RangeError("inputs." + id + " exceeds 4096 characters");
    if (defaults) {
      if (!Object.hasOwn(defaults, id))
        throw new TypeError("Unknown input: " + id);
      if (typeof defaults[id] !== typeof item)
        throw new TypeError(
          "inputs." + id + " must be a " + typeof defaults[id],
        );
    }
    result[id] = item;
  }
  return Object.freeze(result);
}

export function parseOutputs(
  value: unknown,
  durationFrames: number,
): readonly ProjectOutput[] {
  if (!Array.isArray(value) || !value.length || value.length > 16)
    throw new RangeError("Expected 1–16 outputs");
  const ids = new Set<string>();
  return Object.freeze(
    Array.from(value, (item, index): ProjectOutput => {
      const path = "outputs[" + index + "]";
      const data = objectWithKeys(item, path, [
        "id",
        "kind",
        "width",
        "height",
        "frame",
      ]);
      const { id, kind } = data;
      if (
        typeof id !== "string" ||
        !/^[a-z][a-z0-9_-]{0,47}$/u.test(id) ||
        /^(?:con|aux|nul|prn|com[1-9]|lpt[1-9])$/u.test(id)
      )
        throw new TypeError(
          path + ".id must be a portable lowercase output name",
        );
      if (ids.has(id)) throw new TypeError("Duplicate output: " + id);
      ids.add(id);
      if (kind !== "image" && kind !== "video")
        throw new TypeError(path + ".kind must be image or video");
      const width = integer(data.width, path + ".width");
      const height = integer(data.height, path + ".height");
      if (kind === "video" && (width % 2 || height % 2))
        throw new RangeError(path + " video width and height must be even");
      const frame = integer(data.frame, path + ".frame", 0);
      if (frame >= durationFrames)
        throw new RangeError(path + ".frame is outside the project");
      return Object.freeze({ id, kind, width, height, frame });
    }),
  );
}

export function selectedOutput(project: ProjectV2) {
  return project.outputs?.find((spec) => spec.id === project.selectedOutput);
}
