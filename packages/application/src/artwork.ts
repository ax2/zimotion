import { mkdir, mkdtemp, lstat, readFile, rename, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { objectWithKeys } from "../../core/src/validation.js";
import type { Look } from "../templates/art/stage.js";
import { isLook } from "./art-program.js";
import { parseCreativePlan } from "./creative.js";
import type { CreativePlan } from "./creative.js";
import { buildCreativeProject } from "./creative-build.js";
import { AuthoringError } from "./diagnostics.js";
import { publishFile } from "./files.js";
import { renderImage, validateImage } from "./image.js";
import { activeOutput, openProject, selectSnapshot } from "./project.js";
import type { BrowserOptions } from "./preview.js";
import { coverStrip } from "./thumbnail.js";
import { selectionPage } from "./selection-page.js";

export interface ArtworkOptions {
  readonly title: string;
  readonly subtitle?: string;
  readonly style?: "both" | Look;
  readonly seed?: string;
}

const stories = {
  bloom: {
    name: "流光绽放",
    direction: "花瓣从冷蓝过渡到绯红与金色。让光穿过层叠的薄片，花心照亮前景。",
    opening: "从一枚花瓣的起伏和暗纹退到整朵花。",
    detail: "向内蓄势后展开六层花冠。花粉从花心迸出，向外消散。",
    closing: "镜头让出落款位置，高光留在花芯。",
  },
  tide: {
    name: "潮生金海",
    direction: "让群青与朱砂在金色浪脊交界。用刻线表现涌浪，用雁群表现远近。",
    opening: "从浪壁纹理拉开，露出远山与红日。",
    detail: "浪峰从日面前掠过，飞沫被抛向镜头后落回海中。",
    closing: "潮水回落，留出天光安放标题。",
  },
} as const;

function brief(look: Look, options: ArtworkOptions): CreativePlan {
  const { title, subtitle = "", seed = "zimotion" } = options;
  const { opening, detail, closing, direction } = stories[look];
  return parseCreativePlan({
    schemaVersion: 1,
    request: {
      schemaVersion: 1,
      prompt: [title, subtitle].filter(Boolean).join("\n"),
      format: "landscape",
      durationSeconds: 12,
      seed,
    },
    outline: {
      brief: {
        title,
        audience: "封面读者与短片观众",
        intent: "通过主视觉引起注意，在落款时读清标题。",
      },
      assetPlan: { motif: look, palette: "amber", direction },
      storyboard: [
        {
          kind: "opening",
          durationSeconds: 3,
          title: "",
          caption: "",
          visual: opening,
        },
        {
          kind: "detail",
          durationSeconds: 5,
          title: "",
          caption: "",
          visual: detail,
        },
        {
          kind: "closing",
          durationSeconds: 4,
          title,
          caption: subtitle,
          visual: closing,
        },
      ],
    },
  });
}

function existing(path: string) {
  return new AuthoringError(
    "OUTPUT_EXISTS",
    path,
    "Artwork directory already exists",
    "Choose a new directory to preserve existing projects and images.",
  );
}

function paths(directory: string, style: Look) {
  const path = (file: string) => join(directory, style, file);
  return {
    style,
    name: stories[style].name,
    plan: path("plan.json"),
    wide: path("wide.png"),
    square: path("square.png"),
    preview: path("preview.png"),
    project: path("project.zim"),
  };
}

async function buildLook(
  directory: string,
  style: Look,
  plan: CreativePlan,
  browser: BrowserOptions,
) {
  const output = paths(directory, style);
  await buildCreativeProject(plan, output.project);
  const source = openProject(output.project);
  for (const variant of ["wide", "square"] as const) {
    const snapshot = selectSnapshot(source, { variant });
    const frame = activeOutput(snapshot.project)!.frame;
    await renderImage(snapshot, output[variant], frame, browser);
  }
  const preview = coverStrip(
    await readFile(output.wide),
    await readFile(output.square),
  );
  validateImage(preview, 1080, 320);
  await publishFile(output.preview, preview);
  await publishFile(output.plan, JSON.stringify(plan, null, 2) + "\n");
}

export async function createArtwork(
  directory: string,
  options: ArtworkOptions,
  browser: BrowserOptions = {},
) {
  objectWithKeys(options, "artwork", ["title"], ["style", "subtitle", "seed"]);
  const { style = "both" } = options;
  if (style !== "both" && !isLook(style))
    throw new RangeError("Unknown artwork style");
  const styles: Look[] = style === "both" ? ["bloom", "tide"] : [style];
  const plans = styles.map((look) => ({ look, plan: brief(look, options) }));
  const root = resolve(directory);
  try {
    await lstat(root);
    throw existing(root);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await mkdir(dirname(root), { recursive: true });
  const staging = await mkdtemp(join(dirname(root), ".zimotion-create-"));
  const looks = styles.map((look) => paths(root, look));
  const page = join(root, "index.html");
  try {
    for (const { look, plan } of plans)
      await buildLook(staging, look, plan, browser);
    // Reserve the destination only after the source and image checks. A late
    // competitor wins the directory without either request replacing a file.
    try {
      await mkdir(root);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST")
        throw existing(root);
      throw error;
    }
    for (const look of styles)
      await rename(join(staging, look), join(root, look));
    await publishFile(
      page,
      selectionPage(plans[0]!.plan.outline.brief.title, looks),
    );
    return { schemaVersion: 1 as const, directory: root, page, looks };
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
