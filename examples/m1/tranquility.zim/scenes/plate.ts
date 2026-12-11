import { defineScene } from "/@zimotion/v1/scene.js";
import record from "../assets/record.json" with { type: "json" };

const bg = "#0d151a";
export const paper = "#f1e8d4";
export const muted = "#b8c4c0";
export const gold = "#ffc674";
export const rule = "#456064";
const meridian = 12;
const radians = Math.PI / 180;

export type Rect = Readonly<{ x: number; y: number; w: number; h: number }>;
export type Point = readonly [number, number];

export function ease(frame: number, first: number, span: number) {
  const t = Math.min(1, Math.max(0, (frame - first) / span));
  return t * t * (3 - 2 * t);
}

export function atlasPoint(
  lat: number,
  lon: number,
  w: number,
  h: number,
): Point {
  return [((lon + 180) * w) / 360, ((90 - lat) * h) / 180];
}

function image(path: string) {
  const asset = new Image();
  asset.src = "/assets/" + path;
  return asset.decode().then(() => asset);
}

function canvasContext(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is unavailable");
  return context;
}

function projectDisc(atlas: HTMLImageElement) {
  const scratch = document.createElement("canvas");
  scratch.width = atlas.naturalWidth;
  scratch.height = atlas.naturalHeight;
  const source = canvasContext(scratch);
  source.drawImage(atlas, 0, 0);
  const pixels = source.getImageData(0, 0, scratch.width, scratch.height).data;
  const disc = document.createElement("canvas");
  const size = 604;
  disc.width = disc.height = size;
  const ctx = canvasContext(disc);
  const texture = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    const north = 1 - ((y + 0.5) * 2) / size;
    for (let x = 0; x < size; x++) {
      const east = ((x + 0.5) * 2) / size - 1;
      const distance = Math.hypot(east, north);
      if (distance >= 1) continue;
      const toward = Math.sqrt(1 - distance * distance);
      const lat = Math.asin(north) / radians;
      const lon = meridian + Math.atan2(east, toward) / radians;
      const [u, v] = atlasPoint(lat, lon, scratch.width, scratch.height);
      const index = (Math.floor(v) * scratch.width + Math.floor(u)) * 4;
      const output = (y * size + x) * 4;
      const light = Math.max(
        0.34,
        0.63 + toward * 0.47 - east * 0.27 + north * 0.16,
      );
      for (let c = 0; c < 3; c++)
        texture.data[output + c] = pixels[index + c]! * light;
      texture.data[output + 3] = Math.min(255, (1 - distance) * size * 120);
    }
  }
  ctx.putImageData(texture, 0, 0);
  return disc;
}

async function load() {
  const face = new FontFace("Atlas", 'url("/assets/atlas.woff2")', {
    weight: "100 900",
  });
  document.fonts.add(face);
  const [atlas, print, crater, traverse] = await Promise.all([
    image("lroc-color-2k.jpg"),
    image("apollo-bootprint.jpg"),
    image("as11-40-5954.jpg"),
    image("sp214-route-page.png"),
    face.load(),
  ]);
  return { atlas, print, crater, traverse, disc: projectDisc(atlas) };
}
type Assets = Awaited<ReturnType<typeof load>>;

function plate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  assets: Assets,
) {
  const portrait = width < height,
    W = portrait ? 720 : 1280,
    H = portrait ? 1280 : 720;
  const scale = Math.min(width / W, height / H);
  ctx.setTransform(
    scale,
    0,
    0,
    scale,
    (width - W * scale) / 2,
    (height - H * scale) / 2,
  );
  function text(
    value: string,
    x: number,
    y: number,
    size: number,
    color = paper,
    weight = 550,
    align: CanvasTextAlign = "left",
    limit = W - 112,
  ) {
    ctx.font = weight + " " + size + "px Atlas";
    const measured = ctx.measureText(value).width;
    if (measured > limit) {
      if (limit < measured * 0.74)
        throw new Error("Documentary text exceeds its layout: " + value);
      ctx.font = weight + " " + (size * limit) / measured + "px Atlas";
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = "alphabetic";
    ctx.fillText(value, x, y);
  }
  function line(
    points: readonly Point[],
    stroke: string,
    weight = 1,
    dash: number[] = [],
  ) {
    if (points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(...points[0]!);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = weight;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  function fill(r: Rect, color: string) {
    ctx.fillStyle = color;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
  function outline(r: Rect, color: string) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x, r.y, r.w, r.h);
  }
  function dot(x: number, y: number, r: number, color: string) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function crop(r: Rect, draw: () => void) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    draw();
    ctx.restore();
  }
  function photo(
    image: HTMLImageElement,
    r: Rect,
    zoom: number,
    xBias = 0.5,
    yBias = 0.5,
  ) {
    const scale = Math.max(r.w / image.width, r.h / image.height) * zoom;
    const dw = image.width * scale,
      dh = image.height * scale;
    crop(r, () =>
      ctx.drawImage(
        image,
        r.x + (r.w - dw) * xBias,
        r.y + (r.h - dh) * yBias,
        dw,
        dh,
      ),
    );
    outline(r, rule);
  }
  return {
    ctx,
    W,
    H,
    portrait,
    assets,
    text,
    line,
    fill,
    outline,
    dot,
    crop,
    photo,
  };
}

export type Plate = ReturnType<typeof plate>;

export function documentScene(draw: (page: Plate, frame: number) => string) {
  let canvas: HTMLCanvasElement | undefined;
  let ready: Promise<Assets> | undefined;
  return defineScene(async ({ frame }) => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.style.cssText = "display:block;position:fixed;inset:0";
      document.body.append(canvas);
      ready = load();
    }
    if (!ready) throw new Error("Documentary assets did not initialize");
    const assets = await ready;
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
    }
    const ctx = canvasContext(canvas);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const page = plate(ctx, canvas.width, canvas.height, assets);
    const { W, H, line, text, fill } = page;
    ctx.save();
    const label = draw(page, frame);
    ctx.restore();
    line(
      [
        [56, 77],
        [W - 56, 77],
      ],
      rule,
    );
    text("APOLLO 11", 56, 55, 21, gold, 760);
    text(label, W - 56, 55, 19, muted, 650, "right");
    const cue = record.cues.find(
      (c) => frame >= c.startFrame && frame < c.endFrame,
    );
    if (cue) {
      fill({ x: 56, y: H - 89, w: W - 112, h: 49 }, "#061216");
      line(
        [
          [56, H - 89],
          [W - 56, H - 89],
        ],
        rule,
      );
      text(
        cue.text,
        W / 2,
        H - 56,
        page.portrait ? 25 : 23,
        paper,
        650,
        "center",
        W - 146,
      );
    }
  });
}

export function discMarker(x: number, y: number, r: number): Point {
  const latitude = record.site.lat * radians;
  return [
    x +
      r * Math.cos(latitude) * Math.sin((record.site.lon - meridian) * radians),
    y - r * Math.sin(latitude),
  ];
}
