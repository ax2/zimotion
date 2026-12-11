import { defineScene } from "/@zimotion/v1/scene.js";
import { content } from "./content.js";

const palettes = {
  amber: {
    night: "#110c14",
    mist: "#502c695c",
    edge: "#f69c653d",
    fill: "#36528c51",
    light: ["#755fcf", "#aa6ebc", "#ffae8f", "#fff0bb", "#d67576"],
  },
  ultraviolet: {
    night: "#0c1020",
    mist: "#384c9155",
    edge: "#5c9aff40",
    fill: "#b666e345",
    light: ["#4c6caa", "#8058e0", "#bc8efb", "#e2f1ff", "#9072fa"],
  },
  jade: {
    night: "#061712",
    mist: "#1e725f48",
    edge: "#f9c57b35",
    fill: "#517f8850",
    light: ["#39807b", "#72b194", "#cee29f", "#fff0b9", "#b4a755"],
  },
};
const ink = palettes[content.palette];
const styles = `
html,body{margin:0;background:${ink.night};overflow:hidden;color:#fbf1e6}
canvas{position:fixed;width:100vw;height:100vh;inset:0}
.copy{position:fixed;top:50%;left:7.4vw;width:45vw;translate:0 -50%;box-sizing:border-box}
.copy[data-kind=detail]{top:auto;bottom:9vh;translate:0;width:43vw}
.copy[data-kind=closing]{left:50%;top:50%;width:73vw;text-align:center;translate:-50% -50%}
.rule{width:clamp(1.5rem,3.6vw,5rem);height:1px;margin:0 0 1.3rem;background:linear-gradient(90deg,#f0d3b4,#f0d3b450)}
[data-kind=closing] .rule{margin-inline:auto;background:linear-gradient(90deg,#f0d3b450,#f0d3b4,#f0d3b450)}
h1,p{margin:0;overflow-wrap:anywhere;word-break:normal;text-wrap:balance}
h1{--title-size:min(6.8vw,12.2vh);font:400 calc(var(--title-size) * var(--type-scale,1))/1.03 Georgia,"Noto Serif CJK SC","Songti SC",SimSun,serif;letter-spacing:-.047em}
h1:lang(zh){letter-spacing:.052em;line-height:1.18}
[data-kind=detail] h1{--title-size:min(4.7vw,8.8vh)}
[data-kind=closing] h1{--title-size:min(7.6vw,14vh)}
p{--caption-size:min(1.7vw,3.08vh);color:#e5d1c3;font:400 calc(var(--caption-size) * var(--type-scale,1))/1.45 "Aptos","Noto Sans CJK SC","Microsoft YaHei",sans-serif;letter-spacing:.032em;margin-top:clamp(.7rem,1.3vw,1.55rem)}
[data-kind=closing] p{max-width:35ch;margin-inline:auto}
@media(max-aspect-ratio:6/5){
 .copy,.copy[data-kind=detail]{left:8vw;top:auto;bottom:8vh;width:84vw;translate:0}
 .copy[data-kind=closing]{left:50%;top:69%;width:84vw;bottom:auto}
 h1{--title-size:min(10.5vw,11vh)}
 [data-kind=detail] h1{--title-size:min(8.4vw,9vh)}
 [data-kind=closing] h1{--title-size:min(11.8vw,12.4vh)}
 p{--caption-size:min(3.5vw,3.15vh)}
 .rule{margin-bottom:.9rem}
}
`;

function glow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
) {
  const wash = ctx.createRadialGradient(x, y, 0, x, y, radius);
  wash.addColorStop(0, color);
  wash.addColorStop(1, "#0000");
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}

const grain = document.createElement("canvas");
grain.width = grain.height = 157;
const noise = grain.getContext("2d")!;
const texels = noise.createImageData(grain.width, grain.height);
for (let offset = 0; offset < texels.data.length; offset += 4) {
  const value =
    (Math.imul(offset ^ 0x4925, 0x5bd1e995) ^ (offset >>> 6)) >>> 24;
  const tone = value < 128 ? 12 : 242;
  texels.data.set([tone, tone, tone, value % 27], offset);
}
noise.putImageData(texels, 0, 0);

const tau = 2 * Math.PI;
const wave = { aura: 3, weave: 5, orbit: 2 }[content.motif];
const depth = { aura: 0.7, weave: 1.05, orbit: 0.45 }[content.motif];
const smooth = (value: number) => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

type Kind = "opening" | "detail" | "closing";

function draw(
  ctx: CanvasRenderingContext2D,
  kind: Kind,
  progress: number,
  elapsed: number,
  shotIndex: number,
) {
  const { width, height } = ctx.canvas;
  const tall = width / height < 1.2;
  const close = kind === "closing";
  const detail = kind === "detail";
  const flow = smooth(elapsed / 19);
  const phase =
    progress * (close ? 0.31 : 1.05) +
    (detail ? 1.7 + 0.67 * (shotIndex - 1) : close ? 2.65 : 0.42);
  const scale =
    Math.min(height, width) *
    (close
      ? tall
        ? 0.33
        : 0.52
      : detail
        ? tall
          ? 0.64
          : 0.72
        : tall
          ? 0.42
          : 0.46) *
    (0.96 + 0.055 * progress);
  const x = width * (close ? 0.5 : tall ? 0.5 : detail ? 0.82 : 0.734);
  const y =
    height *
    (close ? (tall ? 0.315 : 0.5) : tall ? 0.325 : detail ? 0.27 : 0.51);

  ctx.fillStyle = ink.night;
  ctx.fillRect(0, 0, width, height);
  glow(ctx, x, y, Math.max(width, height) * 0.77, ink.mist);
  glow(ctx, x - 0.62 * scale, y + 0.48 * scale, 1.65 * scale, ink.fill);
  glow(ctx, x + 0.31 * scale, y - 0.29 * scale, 1.16 * scale, ink.edge);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((detail ? -0.81 : close ? -0.2 : -0.42) + 0.095 * Math.sin(phase));
  const spectral = ctx.createLinearGradient(
    -0.8 * scale,
    0.64 * scale,
    0.83 * scale,
    -0.63 * scale,
  );
  const stops = [0, 0.28, 0.51, 0.68, 1];
  ink.light.forEach((color, index) =>
    spectral.addColorStop(stops[index]!, color),
  );
  const glint = ctx.createRadialGradient(
    scale * 0.16,
    -scale * 0.42,
    0,
    scale * 0.16,
    -scale * 0.42,
    scale * 0.47,
  );
  glint.addColorStop(0, ink.light[3]!);
  glint.addColorStop(0.5, ink.light[2]! + "83");
  glint.addColorStop(1, "#0000");
  ctx.strokeStyle = spectral;
  ctx.globalCompositeOperation = "screen";
  const layers = 64;
  const steps = 155;
  for (let layer = 0; layer < layers; layer++) {
    const v = (layer + 0.5) / layers;
    const z = Math.cos(Math.PI * v);
    const slice = Math.sin(Math.PI * v);
    ctx.beginPath();
    for (let step = 0; step <= steps; step++) {
      const theta = (step / steps) * tau;
      const harmonic = Math.sin(wave * theta + phase + z * 2.6);
      const fold = Math.cos(theta * 2 - phase * 0.6 + v * 2.2);
      const radius =
        0.64 + slice * 0.25 + harmonic * (0.11 + 0.095 * slice) * depth;
      const curl = theta + z * 0.48 + 0.13 * fold;
      const px =
        scale * (Math.cos(curl) * radius + fold * 0.116 * slice + z * 0.205);
      const py =
        scale *
        (Math.sin(curl) * radius * (0.58 + slice * 0.215) +
          z * 0.34 +
          0.105 * Math.cos(theta - phase + z));
      if (step === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const ridge = (0.5 + 0.5 * Math.cos(v * 20 - phase * 1.35)) ** 4;
    if (layer % 5 === 0) {
      ctx.strokeStyle = glint;
      ctx.globalAlpha = flow * (close ? 0.15 : 0.45) * (0.52 + ridge);
      ctx.lineWidth = ((2.3 + ridge * 2.8) * scale) / 350;
      ctx.stroke();
    }
    ctx.strokeStyle = spectral;
    ctx.globalAlpha =
      flow * (close ? 0.54 : 1) * (0.16 + 0.54 * ridge + 0.17 * slice);
    ctx.lineWidth = (0.68 + 0.58 * ridge) * Math.max(0.87, scale / 500);
    ctx.stroke();
  }
  ctx.restore();

  // A dark wash leaves negative space behind the typography throughout the move.
  const shade = tall
    ? ctx.createLinearGradient(0, height * 0.48, 0, height * 0.93)
    : ctx.createLinearGradient(0, 0, width * 0.66, 0);
  shade.addColorStop(0, tall ? "#0000" : "#0b0813dc");
  shade.addColorStop(1, tall ? "#080710f0" : "#0000");
  if (close && !tall) glow(ctx, x, y, 0.94 * scale, "#0c091deb");
  else {
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = ctx.createPattern(grain, "repeat")!;
  ctx.fillRect(0, 0, width, height);
  ctx.globalAlpha = 1;
}

const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d", { alpha: false })!;
const style = document.createElement("style");
style.textContent = styles;
const copy = document.createElement("section");
copy.className = "copy";
const rule = document.createElement("div");
rule.className = "rule";
const title = document.createElement("h1");
const caption = document.createElement("p");
copy.append(rule, title, caption);
document.head.append(style);
document.body.append(canvas, copy);

let copyKey = "";

export default defineScene(async ({ frame }) => {
  const shot = content.shots.find(
    ({ start, end }) => start <= frame && frame < end,
  )!;
  const elapsed = frame - shot.start;
  const progress = elapsed / Math.max(1, shot.end - shot.start - 1);
  const scale = Math.min(1, 1280 / Math.max(innerWidth, innerHeight));
  const width = Math.round(innerWidth * scale);
  const height = Math.round(innerHeight * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  draw(
    ctx,
    shot.kind,
    progress,
    shot.kind === "detail" ? elapsed + 8 : elapsed,
    content.shots.indexOf(shot),
  );
  const key = `${shot.start}-${innerWidth}-${innerHeight}`;
  if (key !== copyKey) {
    copy.dataset.kind = shot.kind;
    title.lang = /\p{Script=Han}/u.test(shot.title) ? "zh" : "";
    caption.lang = /\p{Script=Han}/u.test(shot.caption) ? "zh" : "";
    title.textContent = shot.title;
    caption.textContent = shot.caption;
    caption.hidden = !shot.caption;
    copy.style.removeProperty("--type-scale");
    await document.fonts.ready;
    const tall = innerWidth / innerHeight < 1.2;
    const limit =
      innerHeight *
      (tall && shot.kind === "closing" ? 0.46 : tall ? 0.54 : 0.63);
    if (copy.offsetHeight > limit)
      copy.style.setProperty("--type-scale", String(limit / copy.offsetHeight));
    copyKey = key;
  }
  const reveal = smooth((elapsed - 4) / 19);
  copy.style.opacity = String(reveal);
  copy.style.transform = "translateY(" + (1 - reveal) * 17 + "px)";
});
