import { readFileSync } from "node:fs";
import type { ProjectV2 } from "../../core/src/layered-project.js";
import { parseProject } from "../../core/src/project.js";
import type { Resource } from "../../browser/src/renderer.js";
import type { ArtDirection, Look } from "../templates/art/stage.js";
import { compileModules } from "./modules.js";
import type { ProjectSnapshot } from "./project.js";
import { publishSources } from "./source-export.js";

export function isLook(value: unknown): value is Look {
  return value === "bloom" || value === "tide";
}

function program(look: Look) {
  return `// Edit this file to direct the scene. Your changes are local to this project.
// 调整构图和动势，或在 accent 中添加随帧变化的画面。所有时间来自 moment。
import { artProgram } from "./stage.js";
import type { Studio, Moment } from "./stage.js";
import { paint } from "./${look}.js";
import { content } from "./content.js";

const camera = {
  scale: 1,  // 主体比例
  light: 1,  // 主光强度
  energy: 1, // 峰值动势
};

function accent(studio: Studio, moment: Moment) {
  // studio.air 是文字下方的前景画布。可用 studio.random(整数) 获取稳定的随机值。
  // moment.frame 为帧号，moment.beat 依次经过开场 0、展开 1、落款 2。
}

export default artProgram(content, paint, camera, accent);
`;
}

function sources(project: ProjectV2, content: ArtDirection) {
  const directory = new URL(
    "../../../../packages/application/templates/art/",
    import.meta.url,
  );
  const module = (name: Look | "stage") =>
    readFileSync(new URL(name + ".ts", directory));
  const data = JSON.stringify(content, null, 2);
  return new Map([
    ["zimotion.json", Buffer.from(JSON.stringify(project, null, 2) + "\n")],
    ["scenes/program.ts", Buffer.from(program(content.motif))],
    [
      "scenes/content.ts",
      Buffer.from("export const content = " + data + " as const;\n"),
    ],
    ["scenes/stage.ts", module("stage")],
    ["scenes/" + content.motif + ".ts", module(content.motif)],
  ]);
}

export function publishArtwork(
  directory: string,
  project: ProjectV2,
  content: ArtDirection,
) {
  return publishSources(directory, sources(project, content), false);
}

export function poster(
  look: Look,
  format: "wide" | "square",
  title: string,
  caption: string,
  seed: string,
  effect: ArtDirection["effect"] = "none",
) {
  const project: ProjectV2 = {
    schemaVersion: 2,
    width: format === "wide" ? 1880 : 1080,
    height: format === "wide" ? 800 : 1080,
    fps: { numerator: 1, denominator: 1 },
    durationFrames: 1,
    scenes: [
      {
        id: look,
        kind: "typescript",
        entry: "scenes/program.js",
        durationFrames: 1,
      },
    ],
    shots: [
      {
        id: "cover",
        scene: look,
        startFrame: 0,
        endFrame: 1,
        sourceStartFrame: 0,
      },
    ],
  };
  const content: ArtDirection = {
    motif: look,
    poster: true,
    palette: "amber",
    seed,
    effect,
    shots: [{ kind: "closing", start: 0, end: 1, title, caption }],
  };
  return { project, content };
}

// The one-shot API compiles exactly the same sources as the editable poster.
// Only modules selected by the trusted program are in this virtual folder.
export function artCover(...args: Parameters<typeof poster>): ProjectSnapshot {
  const { project, content } = poster(...args);
  const files = sources(project, content);
  const resources = new Map<string, Resource>();
  function read(path: string): Buffer;
  function read(path: string, optional: true): Buffer | undefined;
  function read(path: string, optional = false): Buffer | undefined {
    const bytes = files.get(path);
    if (!bytes && !optional) throw new Error("Missing artwork source " + path);
    return bytes;
  }
  compileModules(read, ["scenes/program.js"], resources, new Map());
  return { project: parseProject(project), resources };
}
