import { defineScene } from "/@zimotion/v1/scene.js";

export const ink = "#152830";
export const paper = "#f3e5c3";
export const rust = "#bc4835";
export const amber = "#ffbc64";
export const impactStart = 528;
export const impactEnd = 531;

export function ease(frame: number, start: number, duration: number) {
  const t = Math.max(0, Math.min(1, (frame - start) / duration));
  return t * t * (3 - 2 * t);
}

export type Rect = Readonly<{ x: number; y: number; w: number; h: number }>;

function image(path: string) {
  const asset = new Image();
  asset.src = path;
  return asset.decode().then(() => asset);
}

function drawPage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  city: HTMLImageElement,
  courier: HTMLImageElement,
) {
  const portrait = width < height;
  const W = portrait ? 720 : 1280;
  const H = portrait ? 1280 : 720;
  const scale = Math.min(width / W, height / H);
  ctx.setTransform(
    scale,
    0,
    0,
    scale,
    (width - W * scale) / 2,
    (height - H * scale) / 2,
  );
  const border = { x: 40, y: 36, w: W - 80, h: H - 72 };
  function fill(r: Rect, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  function line(
    points: readonly (readonly [number, number])[],
    color: string,
    weight = 1,
  ) {
    if (points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(...points[0]!);
    for (const item of points.slice(1)) ctx.lineTo(...item);
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
  function text(
    content: string,
    x: number,
    y: number,
    size: number,
    color = paper,
    weight = 750,
    align: CanvasTextAlign = "left",
    limit = W - 140,
  ) {
    ctx.font = weight + " " + size + "px Lantern";
    const measured = ctx.measureText(content).width;
    if (measured > limit) {
      const fitted = (size * limit) / measured;
      if (fitted < size * 0.72)
        throw new Error("Comic text exceeds its layout: " + content);
      ctx.font = weight + " " + fitted + "px Lantern";
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(content, x, y);
  }
  function panel(r: Rect, draw: () => void) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    draw();
    ctx.restore();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 4;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
  }
  function district(r: Rect, zoom: number, pan: number) {
    const size = Math.max(r.w / city.width, r.h / city.height) * zoom;
    const w = city.width * size,
      h = city.height * size;
    const x = r.x + (r.w - w) * pan;
    ctx.drawImage(city, x, r.y + (r.h - h) * 0.59, w, h);
  }
  function character(x: number, y: number, h: number) {
    ctx.drawImage(courier, x - (200 * h) / 560, y, (400 * h) / 560, h);
  }
  return {
    ctx,
    W,
    H,
    portrait,
    border,
    fill,
    line,
    text,
    panel,
    district,
    character,
  };
}

export type Page = ReturnType<typeof drawPage>;

export function comic(draw: (page: Page, frame: number) => void) {
  let canvas: HTMLCanvasElement | undefined;
  let assets:
    | Promise<[HTMLImageElement, HTMLImageElement, FontFace]>
    | undefined;
  return defineScene(async ({ frame }) => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.style.cssText = "display:block;position:fixed;inset:0";
      document.body.append(canvas);
      const face = new FontFace("Lantern", 'url("/assets/lantern.woff2")', {
        weight: "100 900",
      });
      document.fonts.add(face);
      assets = Promise.all([
        image("/assets/district.svg"),
        image("/assets/courier.svg"),
        face.load(),
      ]);
    }
    if (!assets) throw new Error("Comic assets did not initialize");
    const [city, courier] = await assets;
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
    }
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D is unavailable");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const page = drawPage(ctx, canvas.width, canvas.height, city, courier);
    ctx.save();
    draw(page, frame);
    ctx.restore();
  });
}
