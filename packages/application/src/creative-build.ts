import { lstat, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ProjectV2 } from "../../core/src/layered-project.js";
import {
  assertPlanningActive,
  createCreativePlan,
  parseCreativePlan,
} from "./creative.js";
import type { CreativePlan, CreativeProvider } from "./creative.js";
import { AuthoringError } from "./diagnostics.js";
import { publishFile } from "./files.js";
import { isLook, publishArtwork } from "./art-program.js";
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
  await publishPlan(path, plan);
  return {
    schemaVersion: 1 as const,
    path,
    shots: plan.outline.storyboard.length,
  };
}
async function publishPlan(path: string, plan: CreativePlan) {
  try {
    await publishFile(path, json(plan));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw existing(path);
    throw error;
  }
}

const fps = { numerator: 30, denominator: 1 };
const sizes = {
  landscape: { width: 1920, height: 1080 },
  portrait: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

function shotTimeline(outline: CreativePlan["outline"]) {
  const { motif } = outline.assetPlan;
  let cursor = 0;
  const shots = outline.storyboard.map((shot, index) => {
    const startFrame = cursor;
    cursor += shot.durationSeconds * fps.numerator;
    return {
      id: "shot-" + (index + 1),
      scene: isLook(motif) ? motif : "spectral",
      startFrame,
      endFrame: cursor,
      sourceStartFrame: startFrame,
    };
  });

  return shots;
}

export interface ShotEdit {
  shot: string;
  title?: string;
  caption?: string;
}

export async function editCreativePlan(
  value: unknown,
  destination: string,
  edit: ShotEdit,
) {
  const original = parseCreativePlan(value);
  const { outline } = original;
  const timeline = shotTimeline(outline);
  const index = timeline.findIndex((item) => item.id === edit.shot);
  const timing = timeline[index];
  const before = outline.storyboard[index];
  if (!timing || !before)
    throw new AuthoringError(
      "CREATIVE_SHOT",
      "shot",
      "Unknown storyboard shot",
      "Use a shot ID from this plan, such as shot-1.",
    );
  const title = edit.title === undefined ? before.title : edit.title;
  const caption = edit.caption === undefined ? before.caption : edit.caption;
  const plan = parseCreativePlan({
    ...original,
    outline: {
      ...outline,
      brief:
        before.kind === "closing" ? { ...outline.brief, title } : outline.brief,
      storyboard: outline.storyboard.map((item, i) =>
        i === index ? { ...item, title, caption } : item,
      ),
    },
  });
  const after = plan.outline.storyboard[index]!;
  const changes = (["title", "caption"] as const)
    .filter((key) => before[key] !== after[key])
    .map((field) => ({ field, before: before[field], after: after[field] }));
  if (!changes.length)
    throw new AuthoringError(
      "CREATIVE_UNCHANGED",
      edit.shot,
      "No copy changed",
      "Supply a different title or caption.",
    );
  const path = resolve(destination);
  await publishPlan(path, plan);
  return {
    schemaVersion: 1 as const,
    path,
    shot: timing.id,
    startFrame: timing.startFrame,
    endFrame: timing.endFrame,
    changes,
    briefTitleChanged: outline.brief.title !== plan.outline.brief.title,
  };
}

export async function buildCreativeProject(
  value: unknown,
  destination: string,
) {
  const { request, outline } = parseCreativePlan(value);
  const durationFrames = request.durationSeconds * fps.numerator;
  const shots = shotTimeline(outline);
  const { motif } = outline.assetPlan;
  const project: ProjectV2 = {
    schemaVersion: 2,
    ...sizes[request.format],
    fps,
    durationFrames,
    scenes: [
      {
        id: isLook(motif) ? motif : "spectral",
        kind: "typescript",
        entry: isLook(motif) ? "scenes/program.js" : "scenes/spectral.js",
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
  if (isLook(motif)) {
    const closing = visibleContent.shots.at(-1)!;
    const frame =
      closing.start + Math.floor((closing.end - closing.start) * 0.75);
    const responsive: ProjectV2 = {
      ...project,
      inputs: {
        title: closing.title,
        subtitle: closing.caption,
        seed: request.seed ?? "zimotion",
        scale: 1,
        light: 1,
        energy: 1,
      },
      outputs: [
        { id: "wide", kind: "image", width: 1880, height: 800, frame },
        { id: "square", kind: "image", ...sizes.square, frame },
        { id: "landscape", kind: "video", ...sizes.landscape, frame },
        { id: "portrait", kind: "video", ...sizes.portrait, frame },
      ],
    };
    const output = await publishArtwork(destination, responsive, {
      ...visibleContent,
      shots: visibleContent.shots.map((shot) =>
        shot.kind === "closing" ? { ...shot, title: "", caption: "" } : shot,
      ),
      motif,
      poster: false,
      effect: "none",
      seed: "",
    });
    return { ...output, durationFrames, shots: shots.length };
  }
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
