import type { FrameContext } from "../../core/src/clock.js";
import type { CoverStyle, CoverEffect } from "./cover.js";

// This function is embedded in the trusted one-frame HTML scene. All drawing
// inputs come from the frame context, chosen template and viewport.
export function drawCover(
  context: FrameContext,
  style: CoverStyle,
  effect: CoverEffect,
  seed: string,
) {
  const canvas = document.querySelector("canvas")!;
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const ctx = canvas.getContext("2d")!;
  const w = 1000,
    h = (w * innerHeight) / innerWidth,
    square = h > w * 0.75;
  ctx.scale(innerWidth / w, innerWidth / w);
  const salt = Math.floor(context.random(seed) * 0x100000000);
  const noise = (i: number) => {
    let value = i ^ salt;
    value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
    return ((value ^ (value >>> 16)) >>> 0) / 0x100000000;
  };
  function disc(x: number, y: number, r: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function line(
    x: number,
    y: number,
    x2: number,
    y2: number,
    color: string,
    width = 1,
  ) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  function grain(opacity: number) {
    const tile = document.createElement("canvas");
    tile.width = tile.height = 96;
    const brush = tile.getContext("2d")!;
    const pixels = brush.createImageData(96, 96);
    for (let i = 0; i < 96 * 96; i++) {
      const v = noise(7200 + i);
      pixels.data[i * 4] =
        pixels.data[i * 4 + 1] =
        pixels.data[i * 4 + 2] =
          v > 0.5 ? 255 : 0;
      pixels.data[i * 4 + 3] = Math.round(Math.abs(v - 0.5) * opacity * 255);
    }
    brush.putImageData(pixels, 0, 0);
    ctx.fillStyle = ctx.createPattern(tile, "repeat")!;
    ctx.fillRect(0, 0, w, h);
  }
  if (style === "editorial") {
    ctx.fillStyle = "#f4efdF";
    ctx.fillRect(0, 0, w, h);
    const x = square ? 565 : 789,
      y = square ? h * 0.72 : h * 0.51,
      r = square ? 237 : 182;
    // A folded red paper rosette with individual inked pleats.
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.38);
    for (let i = 0; i < 38; i++) {
      const a = (i / 38) * Math.PI * 1.76 - 0.85,
        b = ((i + 1) / 38) * Math.PI * 1.76 - 0.85;
      const m = (a + b) / 2;
      for (const [start, end, first, last, color] of [
        [a, m, r * 0.91, r, "#e8492e"],
        [m, b, r, r * 0.91, "#b52320"],
      ] as const) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(start) * first, Math.sin(start) * first);
        ctx.lineTo(Math.cos(end) * last, Math.sin(end) * last);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    line(58, h - 28, 942, h - 28, "#34362f", 0.7);
  } else if (style === "blueprint") {
    ctx.fillStyle = "#122d46";
    ctx.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 25) line(x, 0, x, h, "#ffffff09", 0.65);
    for (let y = 0; y < h; y += 25) line(0, y, w, y, "#ffffff09", 0.65);
    const cx = square ? 525 : 762,
      cy = square ? h * 0.72 : h * 0.5,
      r = square ? 224 : 162;
    // Helical wire form, projected onto a fixed isometric plane.
    const project = (a: number, z: number): [number, number] => {
      const radius = r * (0.71 + 0.17 * Math.cos(z * 4.6 + a * 2));
      return [
        cx + radius * Math.cos(a) + z * r * 0.2,
        cy + radius * 0.29 * Math.sin(a) - z * r * 0.77,
      ];
    };
    for (let ring = 0; ring <= 40; ring++) {
      const z = ring / 20 - 1;
      ctx.beginPath();
      for (let j = 0; j <= 144; j++) {
        const [x, y] = project((j * Math.PI) / 72, z);
        if (!j) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle =
        ring >= 24 && ring <= 29
          ? "#ffbb65"
          : "rgba(119,229,224," + (0.3 + (0.52 * ring) / 40) + ")";
      ctx.lineWidth = ring === 25 ? 2 : 1.05;
      ctx.stroke();
    }
    for (const dx of [-1, 1])
      for (const dy of [-1, 1]) {
        const x = cx + dx * r * 1.08,
          y = cy + dy * r;
        line(x - 4, y, x + 4, y, "#9ed1cd", 0.9);
        line(x, y - 4, x, y + 4, "#9ed1cd", 0.9);
      }
  } else {
    ctx.fillStyle = "#f0eddf";
    ctx.fillRect(0, 0, w, h);
    const sunX = square ? 699 : 775;
    disc(sunX, h * (square ? 0.53 : 0.26), square ? 62 : 42, "#c54b36");
    for (let ridge = 0; ridge < 5; ridge++) {
      const colors = ["#d5d9c8", "#b9c6b9", "#92a99d", "#577b72", "#284d49"];
      const points: number[] = [];
      for (let i = 0; i <= 70; i++) {
        const x = (i * w) / 70;
        const mass = square ? 1 : Math.min(1, Math.max(0.02, (x - 370) / 390));
        const crest =
          Math.sin(x / 122 + ridge * 1.55) * 0.44 +
          Math.sin(x / 57 - ridge * 0.63) * 0.19 +
          noise(i + ridge * 100) * 0.17;
        points.push(
          h * (square ? 0.73 : 0.67) +
            ridge * h * 0.077 -
            mass * (0.43 + crest) * h * (square ? 0.18 : 0.27),
        );
      }
      ctx.fillStyle = colors[ridge]!;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let i = 0; i < points.length; i++)
        ctx.lineTo((i * w) / 70, points[i]!);
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
      for (let j = 0; j < 180; j++) {
        const i = 1 + Math.floor(noise(1000 + ridge * 300 + j) * 68);
        const x = (i * w) / 70,
          y = points[i]! + 2 + noise(3000 + j) * 15;
        line(
          x,
          y,
          x - 2 - noise(j) * 8,
          y + 4 + noise(j + 180) * 9,
          "#26423c12",
          0.7,
        );
      }
    }
  }
  if (effect === "grain") grain(0.16);
  if (effect === "halftone") {
    const color = style === "blueprint" ? "#f8e7c34d" : "#292d2938";
    for (let y = 3; y < h; y += 7)
      for (let x = 3; x < w; x += 7) {
        const strength = Math.max(0, x / w - 0.2);
        disc(x, y, 0.35 + strength * 1.85, color);
      }
  }
  if (effect === "glow") {
    const x = w * (square ? 0.63 : 0.78),
      y = h * (square ? 0.68 : 0.44);
    const light = ctx.createRadialGradient(x, y, 0, x, y, w * 0.35);
    light.addColorStop(0, style === "blueprint" ? "#c4ffee85" : "#fff0a6b0");
    light.addColorStop(1, "#fff0a600");
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, w, h);
  }
}
