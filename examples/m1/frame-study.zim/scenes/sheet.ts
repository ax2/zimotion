import { defineScene } from "/@zimotion/v1/scene.js";
import { experiment as study } from "./data.js";

export const ink = "#122e2a",
  paper = "#f3f2e9",
  muted = "#52655e",
  grid = "#c8d0bf",
  lime = "#cee975",
  teal = "#176b58",
  pale = "#a8bfb2";
export const ease = (frame: number, start: number, length: number) => {
  const t = Math.min(1, Math.max(0, (frame - start) / length));
  return t * t * (3 - 2 * t);
};

function surface(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const portrait = w < h,
    W = portrait ? 720 : 1280,
    H = portrait ? 1280 : 720;
  const margin = portrait ? 56 : 72;
  const scale = Math.min(w / W, h / H);
  ctx.setTransform(
    scale,
    0,
    0,
    scale,
    (w - W * scale) / 2,
    (h - H * scale) / 2,
  );
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    weight = 500,
    align: CanvasTextAlign = "left",
    width = W - 2 * margin,
  ) {
    ctx.font = weight + " " + size + "px Study";
    const measured = ctx.measureText(value).width;
    if (measured > width) {
      const fitted = (size * width) / measured;
      if (fitted < size * 0.68)
        throw new Error("Text exceeds its layout: " + value);
      ctx.font = weight + " " + fitted + "px Study";
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(value, x, y);
  }
  function rect(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function line(
    x: number,
    y: number,
    x2: number,
    y2: number,
    color: string,
    weight = 1,
  ) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
  function dot(x: number, y: number, r: number, color: string) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  return { ctx, W, H, margin, portrait, text, rect, line, dot };
}
export type Sheet = ReturnType<typeof surface>;

export function chapter(
  label: string,
  dark: boolean,
  draw: (page: Sheet, frame: number) => void,
) {
  let canvas: HTMLCanvasElement | undefined;
  let font: Promise<FontFace> | undefined;
  return defineScene(async ({ frame }) => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh";
      document.body.append(canvas);
      const face = new FontFace("Study", 'url("/assets/study.woff2")', {
        weight: "100 900",
      });
      document.fonts.add(face);
      font = face.load();
    }
    await font;
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D is unavailable");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = dark ? ink : paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const page = surface(ctx, canvas.width, canvas.height);
    const { W, H, margin, portrait, text, line } = page,
      header = portrait ? 86 : 60,
      footer = H - (portrait ? 74 : 45),
      foreground = dark ? paper : ink,
      subtle = dark ? pale : muted,
      rule = dark ? "#46625a" : grid;
    text("ZiMotion  /  渲染实验", margin, header, 19, foreground, 650);
    text(label, W - margin, header, 19, subtle, 500, "right");
    line(margin, header + 20, W - margin, header + 20, rule);
    draw(page, frame);
    line(margin, footer - 28, W - margin, footer - 28, rule);
    text(
      "来源   " + study.input.source,
      margin,
      footer,
      19,
      subtle,
      500,
      "left",
      W - 2 * margin,
    );
  });
}
