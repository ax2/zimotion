import type { Fps } from "./clock.js";
import { assertFrameCount } from "./clock.js";

export interface ProjectDimensions {
  readonly width: number;
  readonly height: number;
  readonly fps: Fps;
  readonly durationFrames: number;
}

export interface SceneSource {
  readonly kind: "html" | "typescript";
  readonly entry: string;
}

export function objectWithKeys(
  value: unknown,
  path: string,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(path + " must be an object");
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record))
    if (!required.includes(key) && !optional.includes(key))
      throw new TypeError(path + "." + key + " is not supported");
  for (const key of required)
    if (!Object.hasOwn(record, key))
      throw new TypeError(path + "." + key + " is required");
  return record;
}

export function integer(value: unknown, path: string, minimum = 1): number {
  if (typeof value !== "number")
    throw new RangeError(path + " must be a safe integer >= " + minimum);
  assertFrameCount(value, path, minimum);
  return value;
}

export function identifier(value: unknown, path: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(value))
    throw new TypeError(path + " is invalid");
  return value;
}

export function projectDimensions(
  input: Record<string, unknown>,
): ProjectDimensions {
  const rate = objectWithKeys(input.fps, "fps", ["numerator", "denominator"]);
  return {
    width: integer(input.width, "width"),
    height: integer(input.height, "height"),
    durationFrames: integer(input.durationFrames, "durationFrames"),
    fps: Object.freeze({
      numerator: integer(rate.numerator, "fps.numerator"),
      denominator: integer(rate.denominator, "fps.denominator"),
    }),
  };
}

export function sceneSource(
  input: Record<string, unknown>,
  path: string,
): SceneSource {
  const { kind, entry } = input;
  if (kind !== "html" && kind !== "typescript")
    throw new TypeError(path + ".kind must be html or typescript");
  if (
    typeof entry !== "string" ||
    !/^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+$/u.test(
      entry,
    ) ||
    !(kind === "html" ? entry.endsWith(".html") : /\.m?js$/u.test(entry))
  ) {
    throw new TypeError(
      path + ".entry must be a project-relative " + kind + " entry",
    );
  }
  return { kind, entry };
}
