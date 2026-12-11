import { lstat, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ProjectV2 } from "../../core/src/layered-project.js";
import {
  assertPlanningActive,
  createCreativePlan,
  parseCreativePlan,
} from "./creative.js";
import type { CreativeProvider } from "./creative.js";
import { AuthoringError } from "./diagnostics.js";
import { publishFile } from "./files.js";
import { publishSources } from "./source-export.js";

export async function readCreativeJson(file: string): Promise<unknown> {
  const contents = await readFile(file, "utf8");
  try {
    return JSON.parse(contents.replace(/^\uFEFF/u, ""));
  } catch {
    throw new AuthoringError(
      "CREATIVE_JSON",
      resolve(file),
      "Expected valid JSON",
      "Check the request or plan with a JSON editor.",
    );
  }
}

function existing(path: string) {
  return new AuthoringError(
    "OUTPUT_EXISTS",
    path,
    "The plan destination already exists",
    "Choose a new filename to keep the existing plan.",
  );
}

export async function planToFile(
  value: unknown,
  destination: string,
  provider: CreativeProvider,
  signal?: AbortSignal,
) {
  const path = resolve(destination);
  try {
    await lstat(path);
    throw existing(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const plan = await createCreativePlan(value, provider, signal);
  assertPlanningActive(signal);
  try {
    await publishFile(path, json(plan));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw existing(path);
    throw error;
  }
  return {
    schemaVersion: 1 as const,
    path,
    shots: plan.outline.storyboard.length,
  };
}

const fps = { numerator: 30, denominator: 1 };
const sizes = {
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

export async function buildCreativeProject(
  value: unknown,
  destination: string,
) {
  const { request, outline } = parseCreativePlan(value);
  const durationFrames = request.durationSeconds * fps.numerator;
  let cursor = 0;
  const shots = outline.storyboard.map((shot, index) => {
    const startFrame = cursor;
    cursor += shot.durationSeconds * fps.numerator;
    return {
      id: "shot-" + (index + 1),
      scene: "spectral",
      startFrame,
      endFrame: cursor,
      sourceStartFrame: startFrame,
    };
  });
  const project: ProjectV2 = {
    schemaVersion: 2,
    ...sizes[request.format],
    fps,
    durationFrames,
    scenes: [
      {
        id: "spectral",
        kind: "typescript",
        entry: "scenes/spectral.js",
        durationFrames,
      },
    ],
    shots,
  };
  const visibleContent = {
    motif: outline.assetPlan.motif,
    palette: outline.assetPlan.palette,
    shots: outline.storyboard.map(({ kind, title, caption }, index) => ({
      kind,
      title,
      caption,
      start: shots[index]!.startFrame,
      end: shots[index]!.endFrame,
    })),
  };
  const template = new URL(
    "../../../../packages/application/templates/spectral.ts",
    import.meta.url,
  );
  const output = await publishSources(
    destination,
    new Map([
      ["zimotion.json", Buffer.from(json(project))],
      ["scenes/spectral.ts", await readFile(template)],
      [
        "scenes/content.ts",
        Buffer.from(
          "export const content = " +
            json(visibleContent).trimEnd() +
            " as const;\n",
        ),
      ],
    ]),
    false,
  );
  return { ...output, durationFrames, shots: shots.length };
}
