import { defineScene } from "/@zimotion/v1/scene.js";

export const navy = "#0b101a";
export const white = "#f5f0e8";
export const soft = "#b2bdd3";
export const orange = "#ff9457";
export const blue = "#829fff";

export function ease(frame: number, start: number, duration: number) {
  const t = Math.max(0, Math.min(1, (frame - start) / duration));
  return t * t * (3 - 2 * t);
}

export type Point = readonly [x: number, y: number];

function stage(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const portrait = width < height;
  const W = portrait ? 720 : 1280;
  const H = portrait ? 1280 : 720;
  const zoom = Math.min(width / W, height / H);
  ctx.setTransform(
    zoom,
    0,
    0,
    zoom,
    (width - W * zoom) / 2,
    (height - H * zoom) / 2,
  );
  const artX = portrait ? 360 : 920;
  const artY = portrait ? 829 : 386;
  function text(
    content: string,
    x: number,
    y: number,
    size: number,
    color = white,
    weight = 550,
    align: CanvasTextAlign = "left",
    limit = W - 112,
  ) {
    ctx.font = weight + " " + size + "px Signal";
    const measured = ctx.measureText(content).width;
    if (measured > limit) {
      if (measured * 0.75 > limit)
        throw new Error("Promo text exceeds its layout: " + content);
      ctx.font = weight + " " + (size * limit) / measured + "px Signal";
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(content, x, y);
  }
  function trail(points: readonly Point[], stroke: string, width = 1) {
    if (!points.length) return;
    ctx.beginPath();
    ctx.moveTo(...points[0]!);
    for (const p of points.slice(1)) ctx.lineTo(...p);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
  }
  function dot(x: number, y: number, r: number, fill: string) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function headline(
    label: string,
    title: readonly [string, string],
    description: string,
    frame: number,
  ) {
    const top = (portrait ? 179 : 237) + 12 * (1 - ease(frame, 0, 26));
    text(label, 56, top, 21, orange, 650);
    title.forEach((line, index) =>
      text(
        line,
        54,
        top + 93 + 76 * index,
        66,
        white,
        760,
        "left",
        portrait ? 608 : 570,
      ),
    );
    text(
      description,
      56,
      top + 239,
      23,
      soft,
      510,
      "left",
      portrait ? 608 : 570,
    );
  }
  return { ctx, portrait, W, H, artX, artY, text, trail, dot, headline };
}
export type Stage = ReturnType<typeof stage>;

export function shot(
  start: number,
  draw: (page: Stage, frame: number) => void,
) {
  let canvas: HTMLCanvasElement | undefined;
  let font: Promise<FontFace> | undefined;
  return defineScene(async ({ frame }) => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.style.cssText = "display:block;position:fixed;inset:0";
      document.body.append(canvas);
      const face = new FontFace("Signal", 'url("/assets/signal.woff2")', {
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
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas 2D is unavailable");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = navy;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const page = stage(ctx, canvas.width, canvas.height);
    const { W, H, text, trail } = page;
    ctx.save();
    draw(page, frame);
    ctx.restore();
    text("ZICODE  /  ZIMOTION", 56, 56, 19, soft, 700);
    text("程序化图像与视频", W - 56, 56, 17, soft, 570, "right");
    trail(
      [
        [56, 78],
        [W - 56, 78],
      ],
      "#35405a",
    );
    const end = (start + frame + 1) / 900;
    trail(
      [
        [56, H - 65],
        [W - 56, H - 65],
      ],
      "#35405a",
    );
    trail(
      [
        [56, H - 65],
        [56 + (W - 112) * end, H - 65],
      ],
      orange,
      2,
    );
    text(
      String(start + frame).padStart(3, "0") + " / 899",
      W - 56,
      H - 28,
      16,
      soft,
      650,
      "right",
    );
  });
}
