import { frameRandom } from "/@zimotion/v1/clock.js";
import {
  amber,
  comic,
  ease,
  impactEnd,
  impactStart,
  ink,
  paper,
  rust,
} from "./page.js";
import type { Page, Rect } from "./page.js";

const drops = Array.from({ length: 145 }, (_, i) => ({
  x: frameRandom(0, "rain-x-" + i) * 1400,
  y: frameRandom(0, "rain-y-" + i) * 1400,
  speed: 4 + frameRandom(0, "rain-speed-" + i) * 8,
}));

function rain(
  { line }: Page,
  frame: number,
  region: Rect,
  foreground: boolean,
) {
  for (const [index, drop] of drops.entries()) {
    if ((index % 3 === 0) !== foreground) continue;
    const x =
      region.x + (((drop.x + 1400 - (frame % 1400)) % 1400) * region.w) / 1400;
    const length = foreground ? 28 : 12;
    const y =
      region.y + (((drop.y + frame * drop.speed) % 1400) * region.h) / 1400;
    line(
      [
        [x, y],
        [x - length * 0.29, y + length],
      ],
      foreground ? "#cdeace63" : "#bfd7bf36",
      foreground ? 2 : 1,
    );
  }
}

function lamp(page: Page, x: number, y: number, brightness: number, size = 1) {
  const { ctx, fill, line } = page;
  if (brightness > 0) {
    const glow = ctx.createRadialGradient(x, y, 5 * size, x, y, 139 * size);
    glow.addColorStop(0, "#ffd387db");
    glow.addColorStop(0.36, "#ffab5d7d");
    glow.addColorStop(1, "#ff943f00");
    ctx.globalAlpha = brightness;
    ctx.fillStyle = glow;
    ctx.fillRect(x - 139 * size, y - 139 * size, 278 * size, 278 * size);
    ctx.globalAlpha = 1;
  }
  line(
    [
      [x, y + 29 * size],
      [x, y + 200 * size],
    ],
    "#101e28",
    11 * size,
  );
  line(
    [
      [x, y + 72 * size],
      [x + 42 * size, y + 72 * size],
      [x + 64 * size, y + 46 * size],
    ],
    "#101e28",
    8 * size,
  );
  fill(
    { x: x - 30 * size, y: y - 39 * size, w: 60 * size, h: 76 * size },
    "#182d36",
  );
  fill(
    { x: x - 20 * size, y: y - 26 * size, w: 40 * size, h: 49 * size },
    brightness > 0 ? "#ffdb8f" : "#537475",
  );
  line(
    [
      [x - 39 * size, y - 37 * size],
      [x, y - 61 * size],
      [x + 39 * size, y - 37 * size],
    ],
    ink,
    11 * size,
  );
  line(
    [
      [x - 20 * size, y - 3 * size],
      [x + 20 * size, y - 3 * size],
    ],
    "#223d46",
    3 * size,
  );
}

function districtShot(page: Page, frame: number) {
  const {
    portrait,
    border,
    panel,
    district,
    fill,
    character,
    text,
    ctx,
    W,
    H,
  } = page;
  const push = ease(frame, 0, 120);
  panel(border, () => {
    district(border, 1.02 + push * 0.16, 0.66 - push * 0.06);
    rain(page, frame, border, false);
    const figure = portrait ? 450 : 385;
    ctx.save();
    ctx.filter = "brightness(" + (0.28 + 0.72 * ease(frame, 18, 58)) + ")";
    character(W * 0.68 + push * 49, H - 66 - figure, figure);
    ctx.restore();
    rain(page, frame, border, true);
    const shade = ctx.createLinearGradient(54, 0, portrait ? 610 : 795, 0);
    shade.addColorStop(0, "#11232ded");
    shade.addColorStop(1, "#11232d00");
    ctx.fillStyle = shade;
    ctx.fillRect(border.x, border.y, border.w, border.h);
    fill({ x: 78, y: 115, w: 52, h: 5 }, amber);
    text("雨停以前", 77, portrait ? 259 : 256, portrait ? 94 : 124, paper, 880);
    text("末站的灯熄了。", 84, portrait ? 334 : 335, 30, "#f1c488", 610);
  });
}

function closeup(page: Page, frame: number) {
  const { border, panel, district, character, W, H, portrait } = page;
  const push = ease(frame, 120, 145);
  const h = (portrait ? 1300 : 1340) + push * 180;
  panel(border, () => {
    district(border, 1.32 + push * 0.1, 0.34);
    rain(page, frame, border, false);
    character(W * (portrait ? 0.43 : 0.52) - 19 * push, H * 0.43 - h * 0.24, h);
    rain(page, frame, border, true);
  });
}

function dialogue(page: Page, frame: number) {
  const { border, panel, district, character, W, H, portrait } = page;
  const shift = ease(frame, 276, 138);
  const h = portrait ? 690 : 628;
  panel(border, () => {
    district(border, 1.2, portrait ? 0.8 : 0.44);
    rain(page, frame, border, false);
    character(
      W * (portrait ? 0.6 : 0.71) + shift * 24,
      H * (portrait ? 0.405 : 0.071) + shift * 16,
      h,
    );
    rain(page, frame, border, true);
  });
}

function contact(page: Page, frame: number) {
  const {
    border,
    ctx,
    panel,
    district,
    character,
    W,
    H,
    portrait,
    fill,
    line,
    text,
  } = page;
  const run = ease(frame, 459, 69);
  const light = ease(frame, impactEnd, 43);
  const flash = frame >= impactStart && frame < impactEnd;
  const lampX = W * (portrait ? 0.64 : 0.76),
    lampY = H * (portrait ? 0.37 : 0.43);
  const h = portrait ? 565 : 479;
  const finishX = lampX - (portrait ? 89 : 98);
  const finishY = lampY + h * 0.52;
  const distance = portrait ? 260 : 484;
  const height = portrait ? 264 : 145;
  panel(border, () => {
    district(border, 1.21, 0.51 + run * 0.31);
    if (flash) {
      fill(border, "#ffe19b");
      for (let i = 0; i < 27; i++) {
        const angle = (i * Math.PI * 2) / 27;
        line(
          [
            [lampX + 126 * Math.cos(angle), lampY + 126 * Math.sin(angle)],
            [lampX + 1050 * Math.cos(angle), lampY + 1050 * Math.sin(angle)],
          ],
          i % 4 ? rust : ink,
          i % 4 ? 3 : 9,
        );
      }
    } else {
      const stairs: [number, number][] = [];
      for (let step = 0; step < 8; step++) {
        const x = finishX - distance - 23 + (distance * step) / 8;
        const y = finishY + height - (height * step) / 8;
        stairs.push([x, y], [x + distance / 8, y]);
      }
      stairs.push([finishX - 23, finishY], [border.x + border.w, finishY]);
      ctx.beginPath();
      ctx.moveTo(...stairs[0]!);
      for (const point of stairs.slice(1)) ctx.lineTo(...point);
      ctx.lineTo(border.x + border.w, H);
      ctx.lineTo(stairs[0]![0], H);
      ctx.closePath();
      ctx.fillStyle = "#203b45";
      ctx.fill();
      line(stairs, "#87aaa1", 3);
      line(
        [
          [lampX, lampY + 48],
          [lampX, finishY],
        ],
        "#101e28",
        10,
      );
      for (let i = 0; i < 15; i++) {
        const x = lampX - 88 - ((i * 77 + frame * 28) % (W * 0.67));
        const y = H * 0.44 + i * 29;
        if (frame < impactStart)
          line(
            [
              [x - 207, y + 84],
              [x, y],
            ],
            i % 4 ? "#bfd8ca9a" : "#ffc77b",
            i % 4 ? 1.7 : 3,
          );
      }
      rain(page, frame, border, true);
    }
    const hop = 17 * Math.abs(Math.sin(run * Math.PI * 8));
    character(
      finishX - distance * (1 - run),
      finishY + height * (1 - run) - h * 0.975 - hop,
      h,
    );
    lamp(page, lampX, lampY, flash ? 0 : light, portrait ? 0.93 : 1.05);
    if (flash)
      text(
        "啪！",
        border.x + 50,
        border.y + 136,
        portrait ? 91 : 116,
        rust,
        900,
      );
    if (frame > 555) {
      const r = {
        x: border.x + 33,
        y: H - 129,
        w: portrait ? 334 : 384,
        h: 60,
      };
      fill(r, ink);
      text("最后一盏，亮了。", r.x + 19, r.y + 41, 30, paper, 770);
    }
  });
}

function panels(page: Page, frame: number) {
  const {
    border,
    W,
    H,
    portrait,
    district,
    panel,
    character,
    text,
    fill,
    ctx,
  } = page;
  const gap = 19;
  const a = portrait
    ? { x: border.x, y: border.y, w: border.w, h: 422 }
    : { x: border.x, y: border.y, w: 509, h: border.h };
  const b = portrait
    ? { x: border.x, y: a.y + a.h + gap, w: border.w, h: 346 }
    : { x: a.x + a.w + gap, y: a.y, w: border.w - a.w - gap, h: 316 };
  const c = {
    x: b.x,
    y: b.y + b.h + gap,
    w: b.w,
    h: H - border.y - (b.y + b.h + gap),
  };
  const caption = (r: Rect, words: string) => {
    fill({ x: r.x + 18, y: r.y + r.h - 56, w: 226, h: 39 }, paper);
    text(words, r.x + 28, r.y + r.h - 29, 22, ink, 720);
  };
  panel(a, () => {
    district(a, 1.15, 0.67);
    const y = a.y + a.h * 0.46;
    lamp(page, a.x + a.w * 0.49, y, 1, portrait ? 1.03 : 1.36);
    caption(a, "站灯重新亮起");
  });
  panel(b, () => {
    if (frame < 680) return fill(b, ink);
    district(b, 1.76, 0.33);
    const h = portrait ? 1110 : 1050;
    character(b.x + b.w * 0.54, b.y + b.h * 0.43 - h * 0.23, h);
    caption(b, "雨点渐稀");
  });
  panel(c, () => {
    if (frame < 704) return fill(c, ink);
    district(c, 1.14, 0.93);
    const glow = ctx.createLinearGradient(c.x, c.y, W, c.y + c.h);
    glow.addColorStop(0, "#101e286b");
    glow.addColorStop(1, "#ffc57a67");
    ctx.fillStyle = glow;
    ctx.fillRect(c.x, c.y, c.w, c.h);
    caption(c, "可以回家了");
  });
}

function chapter(page: Page, frame: number) {
  const { ctx, W, H, border, panel, fill, text, character, portrait } = page;
  const y = portrait ? 532 : 306;
  panel(border, () => {
    fill(border, "#e7c998");
    const tint = ctx.createLinearGradient(0, 20, W, H);
    tint.addColorStop(0, "#f6e5bf");
    tint.addColorStop(1, "#d0a070");
    ctx.fillStyle = tint;
    ctx.fillRect(border.x, border.y, border.w, border.h);
    const h = portrait ? 620 : 547;
    ctx.globalAlpha = 0.84;
    character(W * (portrait ? 0.59 : 0.75), H - 31 - h, h);
    ctx.globalAlpha = 1;
    const top = y - 117 + (1 - ease(frame, 810, 29)) * 16;
    text("第一话", 81, top, 30, rust, 780);
    text("末班灯", 74, top + 131, portrait ? 118 : 151, ink, 900);
    text("雨城短篇", 80, top + 197, 34, rust, 710);
  });
}

export default comic((page, frame) => {
  if (frame < 120) districtShot(page, frame);
  else if (frame < 270) closeup(page, frame);
  else if (frame < 450) dialogue(page, frame);
  else if (frame < 660) contact(page, frame);
  else if (frame < 810) panels(page, frame);
  else chapter(page, frame);
});
