import type { Fps } from "./clock.js";
import { integer, objectWithKeys } from "./validation.js";
export { identifier, integer, objectWithKeys } from "./validation.js";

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
