import { parseProject } from "../../core/src/project.js";
import { artCover } from "./art-program.js";
import { drawCover } from "./cover-art.js";
import type { ProjectSnapshot } from "./project.js";

export const coverStyles = [
  "editorial",
  "blueprint",
  "ink",
  "bloom",
  "tide",
] as const;
export const coverEffects = ["none", "grain", "halftone", "glow"] as const;
export type CoverStyle = (typeof coverStyles)[number];
export type CoverEffect = (typeof coverEffects)[number];
export interface CoverOptions {
  title: string;
  subtitle?: string;
  style?: CoverStyle;
  effect?: CoverEffect;
  format?: "wide" | "square";
  seed?: string;
}

function text(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function fitCopy() {
  const copy = document.querySelector<HTMLElement>(".copy")!;
  const title = document.querySelector<HTMLElement>("h1")!;
  const subtitle = document.querySelector<HTMLElement>("p");
  const box = copy.getBoundingClientRect();
  const square = innerWidth === innerHeight;
  for (
    let size = Math.round(innerWidth * (square ? 0.089 : 0.07));
    size >= Math.ceil(innerWidth * 0.033);
    size -= 1
  ) {
    title.style.fontSize = size + "px";
    if (subtitle)
      subtitle.style.fontSize =
        Math.max(innerWidth * 0.018, size * 0.29) + "px";
    if (
      copy.scrollHeight <= box.height + 1 &&
      copy.scrollWidth <= box.width + 1
    )
      return;
  }
  throw new Error(
    "Cover text exceeds the layout. Shorten the title or subtitle.",
  );
}

export function createCover(options: CoverOptions): ProjectSnapshot {
  const {
    title,
    subtitle = "",
    style = "editorial",
    effect = "none",
    format = "wide",
    seed = "zimotion",
  } = options;
  if (typeof title !== "string" || !title.trim())
    throw new Error("Cover title is required");
  if (typeof subtitle !== "string" || typeof seed !== "string")
    throw new Error("Expected text for subtitle and seed");
  if (
    !coverStyles.includes(style) ||
    !coverEffects.includes(effect) ||
    !["wide", "square"].includes(format)
  )
    throw new Error("Unknown cover style, effect or format");
  if (style === "bloom" || style === "tide")
    return artCover(style, format, title.trim(), subtitle.trim(), seed, effect);
  const square = format === "square";
  const project = parseProject({
    schemaVersion: 1,
    width: square ? 1080 : 1880,
    height: square ? 1080 : 800,
    durationFrames: 1,
    fps: { numerator: 1, denominator: 1 },
    scenes: [
      {
        id: "cover",
        kind: "html",
        entry: "cover.html",
        startFrame: 0,
        endFrame: 1,
      },
    ],
  });
  // User copy goes into HTML text nodes; rendering arguments go into a JSON literal.
  const args = JSON.stringify([style, effect, seed]).replaceAll("<", "\\u003c");
  const html =
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>ZiMotion Cover</title><style>' +
    "*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden}canvas{position:absolute;inset:0;width:100%;height:100%}" +
    'body{color:#242b25;font-family:"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif}' +
    ".copy{position:absolute;left:6%;top:14%;width:52%;height:72%;display:flex;flex-direction:column;justify-content:safe center;align-items:flex-start}" +
    ".copy>*{flex:none}i{display:block;height:.45vw;width:4.6vw;background:#c73824;margin:0 0 2vw}" +
    "h1,p{margin:0;max-width:100%;white-space:pre-line;overflow-wrap:anywhere;word-break:normal;text-wrap:balance}" +
    "h1{line-height:1.18;letter-spacing:-.055em;font-weight:800}p{margin-top:1.45vw;letter-spacing:.08em;line-height:1.65}" +
    ".blueprint{color:#e0f4ec}.blueprint i{background:#ffb76a}.blueprint p{color:#a5d3cf}" +
    '.ink{color:#203e37;font-family:"Noto Serif CJK SC","Songti SC","SimSun",serif}.ink h1{font-weight:600;letter-spacing:.025em}.ink i{width:2.8vw;height:.3vw}.ink p{color:#425e52}' +
    "@media(max-aspect-ratio:4/3){.copy{left:8%;top:8%;height:37%;width:84%;justify-content:flex-start}i{margin-bottom:4vw;height:.65vw;width:8vw}p{margin-top:2.6vw}}" +
    '</style><body class="' +
    style +
    '"><canvas aria-hidden="true"></canvas><main class="copy"><i aria-hidden="true"></i><h1>' +
    text(title.trim()) +
    "</h1>" +
    (subtitle.trim() ? "<p>" + text(subtitle.trim()) + "</p>" : "") +
    "</main><script>" +
    "window.zimotion.onFrame(async ctx=>{await document.fonts.ready;(" +
    drawCover.toString() +
    ")(ctx,..." +
    args +
    ");(" +
    fitCopy.toString() +
    ")();});</script></body></html>";
  return {
    project,
    resources: new Map([
      ["/cover.html", { body: html, contentType: "text/html; charset=utf-8" }],
    ]),
  };
}
