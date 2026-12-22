import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { ProjectOutput } from "../../core/src/clock.js";
import type { Project } from "../../core/src/project.js";
import type { VideoEncoding } from "../../browser/src/video-encoding.js";
import type { Story } from "./story.js";

type Media = ProjectOutput & VideoEncoding & { image: string; movie?: string };
type Program = Extract<Project, { schemaVersion: 2 }>;

const text = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const hash = (content: string) =>
  createHash("sha256").update(content).digest("base64");
const asset = async (name: string) =>
  (await readFile(new URL(name, import.meta.url), "utf8")).replaceAll(
    "\r\n",
    "\n",
  );
const two = (n: number) => String(n).padStart(2, "0");

function stamp(seconds: number) {
  const hundredths = Math.round(seconds * 100);
  return (
    two(Math.floor(hundredths / 6000)) +
    ":" +
    two(Math.floor(hundredths / 100) % 60) +
    "." +
    two(hundredths % 100)
  );
}

function cueList(story: Story, project: Program, period: number) {
  const items = story.script.segments.map(({ narration }, i) => {
    const { startFrame, endFrame } = project.shots[i]!;
    const start = startFrame * period;
    return `<button disabled type="button" data-seconds="${start}" data-end="${endFrame * period}"><span class="mono">${stamp(start)}</span><span>${text(narration)}</span></button>`;
  });
  return `<aside><h2>逐句口播 <small>点击定位</small></h2><div class="cues">${items.join("")}</div></aside>`;
}

function mediaInfo(item: Media) {
  const quality = item.crf === undefined ? "" : " · CRF " + item.crf;
  return `<figcaption><span>${item.id}</span><span class="mono">${item.width} × ${item.height}${quality}</span><a download href="${item.image}">${item.movie ? "样帧" : "原图"} PNG</a>${item.movie ? `<a download href="${item.movie}">成片 MP4</a>` : ""}</figcaption>`;
}

// File names and IDs in attributes come from the portable output and track
// validators or fixed application names. Source copy appears only in text nodes.
export async function deliveryPage(
  outputs: readonly Media[],
  downloads: readonly { label: string; href: string }[],
  project: Program,
  story: Story | undefined,
  editable: boolean,
) {
  const [style, js] = await Promise.all([
    asset("handoff.css"),
    asset("handoff-player.js"),
  ]);
  const script = js.replace(/^\/\/# sourceMappingURL=.*$/gmu, "");
  if (/<\/script/iu.test(script) || /<\/style/iu.test(style))
    throw new Error("Invalid delivery page assets");
  const period = project.fps.denominator / project.fps.numerator;
  const videos = outputs.filter((item) => item.movie);
  const stills = outputs.filter((item) => !item.movie);
  // A pair of different crops can share a baseline without cropping either image.
  const columns = stills
    .map(
      ({ width, height }) =>
        Math.min(2.8, Math.max(0.7, width / height)) + "fr",
    )
    .join(" ");
  const css =
    style +
    (stills.length === 2
      ? `@media(min-width:921px){.stills{grid-template-columns:${columns}}.stills .wide{grid-column:auto}}`
      : "");
  const title = story ? text(story.script.title) : "作品交付";
  const chapters =
    story && videos.length ? cueList(story, project, period) : "";
  const films = videos
    .map(
      (
        item,
      ) => `<section class="screen ${chapters ? "narrated" : ""}" data-playback data-frame-seconds="${period}">
   <figure>
    <div class="stage"><video playsinline preload="metadata" controls poster="${item.image}" src="${item.movie}" aria-label="${item.id}"></video>
    <span class="poster mono">样帧　${stamp(item.frame * period)}</span></div>
    <p hidden class="error">此设备无法播放预览。请下载 MP4 在本地播放器中打开。</p>
    ${mediaInfo(item)}
   </figure>${chapters}
  </section>`,
    )
    .join("");
  const pictures = stills
    .map(
      (
        item,
      ) => `<figure class="${item.width / item.height > 1.55 ? "wide" : "normal"}">
  <a class="picture" href="${item.image}"><img src="${item.image}" alt="${item.id}" width="${item.width}" height="${item.height}"></a>${mediaInfo(item)}</figure>`,
    )
    .join("");
  const buttons = downloads
    .map(
      ({ label, href }) =>
        `<a download href="${href}">${text(label)} <span aria-hidden="true">↓</span></a>`,
    )
    .join("");
  return `<!doctype html><html lang="zh-CN"><head>
 <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; media-src 'self' file:; style-src 'sha256-${hash(css)}'; script-src 'sha256-${hash(script)}'; base-uri 'none'; form-action 'none'">
 <title>${title} · ZiMotion</title><style>${css}</style></head>
 <body><header><strong><i aria-hidden="true"></i>ZiMotion</strong><a href="#files">交付文件　↓</a></header>
 <main><div class="intro"><h1>${title}</h1><div class="meta">${videos.length ? `<span>${videos.length} 条视频</span><span class="mono">${stamp(project.durationFrames * period)} · ${Number((1 / period).toFixed(3))} fps</span>` : ""}${stills.length ? `<span>${stills.length} 张图片</span>` : ""}</div></div>
 ${films}
 ${story ? `<details><summary>查看原文</summary><p>${text(story.request.source)}</p></details>` : ""}
 ${stills.length ? `<section class="images"><h2>静态作品 <small>点击查看原图</small></h2><div class="stills ${stills.length === 1 ? "solo" : ""}">${pictures}</div></section>` : ""}
 <section id="files"><h2>交付文件</h2><nav>${buttons}</nav>
 ${editable ? "<p>继续编辑时请保留整个 <code>project.zim</code> 目录。用 <code>inputs.json</code> 恢复出片参数。运行前请检查源码和素材授权。</p>" : ""}
 </section></main>${videos.length ? `<script type="module">${script}</script>` : ""}</body></html>`;
}
