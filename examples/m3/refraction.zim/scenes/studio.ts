import { defineScene } from "/@zimotion/v1/scene.js";
import { createStudio } from "./draw.js";

let studio: ReturnType<typeof createStudio> | undefined;
let canvas: HTMLCanvasElement;
let title: HTMLElement;
let font: Promise<FontFace>;

export default defineScene(async ({ frame }) => {
  if (!studio) {
    canvas = document.createElement("canvas");
    canvas.style.cssText =
      "position:fixed;inset:0;width:100vw;height:100vh;display:block";
    document.body.append(canvas);
    studio = createStudio(canvas);
    const face = new FontFace(
      "Refraction Serif",
      'url("/assets/refraction.woff2")',
      { weight: "200 900" },
    );
    document.fonts.add(face);
    font = face.load();
    const style = document.createElement("style");
    style.textContent = `
    .signature{position:absolute;left:7.2%;top:32%;color:#fff0d3;font:550 min(10vw,18vh)/.98 "Refraction Serif";margin:0;letter-spacing:.045em}
    .signature small{display:block;font:600 min(1.2vw,2.1vh)/1.4 "Refraction Serif";letter-spacing:.25em;margin-bottom:1.5em;color:#edbe8f}
    .signature span{display:block;font:500 min(1.35vw,2.4vh)/1.3 "Refraction Serif";letter-spacing:.14em;margin-top:2.2em;color:#f8e2c3}
    @media(max-aspect-ratio:6/5){
      .signature{text-align:center;left:6%;right:6%;top:12%;font-size:min(18vw,14vh)}
      .signature small{font-size:min(2.8vw,2.2vh);margin-bottom:1.1em}
      .signature span{font-size:min(3vw,2.3vh);margin-top:1.1em}
    }`;
    document.head.append(style);
    title = document.createElement("h1");
    title.className = "signature";
    title.innerHTML =
      "<small>R E F R A C T I O N</small>折光<span>ZiMotion</span>";
    document.body.append(title);
  }
  await font;
  // Keep the rendering workload bounded on Chromium's software rasterizer.
  const scale = Math.min(1, 1280 / Math.max(innerWidth, innerHeight));
  const width = Math.round(innerWidth * scale),
    height = Math.round(innerHeight * scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const shot = studio.render(frame);
  title.style.visibility = shot.titleAlpha > 0 ? "visible" : "hidden";
  title.style.opacity = String(shot.titleAlpha);
  title.style.transform = "translateY(" + 12 * (1 - shot.titleAlpha) + "px)";
});
