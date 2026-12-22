import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Fps } from "../../core/src/clock.js";
import type { Clip } from "../../core/src/index.js";
import type { ReviewBinding } from "./review-notes.js";
import type { FramePair } from "./motion-review.js";
import type { SuggestedFrame } from "./suggested-frames.js";
import type { ChangeBounds } from "./pixel-difference.js";
import type { checkAudio, compareAudio } from "./audio-review.js";

export interface DeskFrame {
  readonly frame: number;
  readonly shot: string;
  readonly image: string;
  readonly before?: string;
  readonly delta?: {
    readonly image: string;
    readonly changedRatio: number;
    readonly maxChannelDelta: number;
    readonly bounds?: ChangeBounds;
  };
}
export interface DeskWarning {
  readonly frame: number;
  readonly shot: string;
  readonly code: string;
  readonly layer?: string;
  readonly track?: string;
  readonly overlap?: {
    readonly otherLayer: string;
    readonly first: Clip;
    readonly second: Clip;
  };
  readonly endFrame?: number;
}
export interface DeskData extends ReviewBinding {
  readonly kind: "review" | "quality";
  readonly fps: Fps;
  readonly durationFrames: number;
  readonly gaps: readonly {
    readonly startFrame: number;
    readonly endFrame: number;
  }[];
  readonly samples: readonly DeskFrame[];
  readonly suggestedFrames?: readonly SuggestedFrame[];
  readonly warnings: readonly DeskWarning[];
  readonly subject: string;
  readonly motion?: {
    readonly pairs: readonly FramePair[];
    readonly peaks: readonly FramePair[];
  };
  readonly audio?:
    | ReturnType<typeof checkAudio>
    | ReturnType<typeof compareAudio>;
}

// The HTML is opened directly, without fetching JSON or loading the scene.
// Only the compiled first-party modules are executable, never report fields.
const asset = async (file: string) =>
  (await readFile(new URL(file, import.meta.url), "utf8")).replaceAll(
    "\r\n",
    "\n",
  );
const digest = (source: string) =>
  createHash("sha256").update(source).digest("base64");

export async function writeInspection(
  run: string,
  report: string,
  data: Omit<DeskData, "reportSha256">,
) {
  const [template, css, parser, client, chart, editor, inspector] =
    await Promise.all([
      asset("review-desk.html"),
      asset("review-desk.css"),
      asset("review-notes.js"),
      asset("review-client.js"),
      asset("review-plot.js"),
      asset("review-editor.js"),
      asset("review-inspector.js"),
    ]);
  const script = [
    parser,
    chart,
    editor,
    inspector,
    client,
    "mountReview(parseReviewNotes,renderReviewPlot,reviewEditor,inspectReview,reviewSignal);",
  ]
    .join("\n")
    .replace(/^\/\/# sourceMappingURL=.*$/gmu, "");
  if (/<\/script/i.test(script) || /<\/style/i.test(css))
    throw new Error("Invalid offline viewer assets");
  const reportSha256 = createHash("sha256")
    .update(await readFile(report))
    .digest("hex");
  const evidence = JSON.stringify({ ...data, reportSha256 })
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  const page = template
    .replace("__SCRIPT_HASH__", () => digest(script))
    .replace("__CSS_HASH__", () => digest(css))
    .replace(/\s*\/\*__CSS__\*\/\s*/u, () => css)
    .replace(/\s*\/\*__SCRIPT__\*\/\s*/u, () => script)
    .replace('"__PROOF__"', () => evidence);
  const viewer = join(run, data.kind + ".html");
  await writeFile(viewer, page, { flag: "wx" });
  return { viewer, reportSha256 };
}
