import record from "../assets/record.json" with { type: "json" };
import {
  atlasPoint,
  discMarker,
  documentScene,
  ease,
  gold,
  muted,
  paper,
  rule,
} from "./plate.js";
import type { Plate, Point, Rect } from "./plate.js";
import { orbit, volume } from "./orbit.js";

const coordinates =
  record.site.lat.toFixed(4) + "° N  /  " + record.site.lon.toFixed(4) + "° E";

function overview(page: Plate, frame: number) {
  const { ctx, W, H, portrait, assets, fill, text, dot, line } = page;
  const reveal = ease(frame, 0, 118);
  const r = (portrait ? 251 : 244) * (0.83 + 0.17 * reveal);
  const x = portrait ? W / 2 : 891 + (1 - reveal) * 52,
    y = portrait ? 857 + (1 - reveal) * 37 : 354 + (1 - reveal) * 27;
  page.crop({ x: 0, y: 79, w: W, h: H - 172 }, () => {
    volume(page, x, y, r);
    orbit(page, x, y, r, frame, false);
    ctx.save();
    ctx.shadowColor = "#000713";
    ctx.shadowOffsetX = 19;
    ctx.shadowOffsetY = 25;
    ctx.shadowBlur = 39;
    ctx.drawImage(assets.disc, x - r, y - r, r * 2, r * 2);
    ctx.restore();
    orbit(page, x, y, r, frame, true);
  });
  if (!portrait) {
    const shade = ctx.createLinearGradient(0, 0, 657, 0);
    shade.addColorStop(0, "#090d16");
    shade.addColorStop(0.58, "#090d16c9");
    shade.addColorStop(1, "#090d1600");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 79, 657, H - 172);
  }
  const [mx, my] = discMarker(x, y, r);
  line(
    [
      [mx - 13, my],
      [mx + 13, my],
    ],
    gold,
    1.5,
  );
  line(
    [
      [mx, my - 13],
      [mx, my + 13],
    ],
    gold,
    1.5,
  );
  dot(mx, my, 4, gold);
  const top = portrait ? 190 : 192;
  text("1969 年 7 月 20 日  /  UTC", 56, top, 24, gold, 680);
  ctx.save();
  ctx.globalAlpha = 0.55 + 0.45 * ease(frame, 4, 43);
  ctx.shadowColor = "#090b16";
  ctx.shadowBlur = 15;
  text("静海", 54, top + 117 + 12 * (1 - reveal), 112, "#fff2db", 850);
  text("着陆点", 54, top + 230 + 12 * (1 - reveal), 112, "#f4d6ab", 850);
  ctx.restore();
  fill({ x: 56, y: top + 255, w: 48, h: 4 }, gold);
  text("阿波罗 11 号 · 鹰号登月舱", 56, top + 309, 26, muted, 640);
  text(coordinates, 56, top + 359, 24, paper, 680);
  text(
    "底图  NASA SVS / LROC",
    W - 56,
    portrait ? 1154 : 606,
    17,
    muted,
    580,
    "right",
  );
  return "月面档案";
}

function region(page: Plate, frame: number) {
  const { ctx, W, portrait, assets, text, crop, outline, fill, dot, line } =
    page;
  const r: Rect = portrait
    ? { x: 56, y: 445, w: 608, h: 583 }
    : { x: 462, y: 133, w: 762, h: 442 };
  const zoom = ease(frame, 150, 213);
  const extentX = 123 - 87 * zoom,
    extentY = (extentX * r.h) / r.w;
  const lng = 2 + 21.3 * zoom,
    lat = 10 - 8.5 * zoom;
  const [sx, sy] = atlasPoint(
    lat + extentY / 2,
    lng - extentX / 2,
    assets.atlas.width,
    assets.atlas.height,
  );
  const [xEnd, yEnd] = atlasPoint(
    lat - extentY / 2,
    lng + extentX / 2,
    assets.atlas.width,
    assets.atlas.height,
  );
  const position = (la: number, lo: number): Point => [
    r.x + ((lo - lng + extentX / 2) * r.w) / extentX,
    r.y + ((lat + extentY / 2 - la) * r.h) / extentY,
  ];
  crop(r, () => {
    ctx.drawImage(
      assets.atlas,
      sx,
      sy,
      xEnd - sx,
      yEnd - sy,
      r.x,
      r.y,
      r.w,
      r.h,
    );
    const gridStep = zoom > 0.56 ? 10 : 20;
    for (let d = -100; d <= 100; d += gridStep) {
      const x = position(lat, d)[0],
        y = position(d, lng)[1];
      if (x > r.x + 17 && x < r.x + r.w - 17) {
        line(
          [
            [x, r.y],
            [x, r.y + r.h],
          ],
          "#8ca9a277",
        );
        text(d + "°", x + 4, r.y + 20, 14, paper, 650, "left", 49);
      }
      if (y > r.y + 32 && y < r.y + r.h - 20) {
        line(
          [
            [r.x, y],
            [r.x + r.w, y],
          ],
          "#8ca9a277",
        );
        text(d + "°", r.x + 8, y - 7, 14, paper, 650, "left", 50);
      }
    }
    const [x, y] = position(record.site.lat, record.site.lon);
    line(
      [
        [x, y],
        [x + 30, y + 46],
        [x + 120, y + 46],
      ],
      gold,
      2,
    );
    dot(x, y, 8, "#14201e");
    dot(x, y, 4, gold);
    fill({ x: x + 29, y: y + 43, w: 96, h: 30 }, "#132427");
    text("鹰号", x + 44, y + 65, 18, gold, 740, "left", 74);
  });
  outline(r, rule);
  const at = portrait ? 156 : 206;
  text("月面坐标  /  LRO", 56, at, 22, gold, 680);
  text(
    "静海西南缘",
    54,
    at + 89,
    portrait ? 68 : 64,
    paper,
    820,
    "left",
    portrait ? 600 : 398,
  );
  text(coordinates, 56, at + 148, 23, paper, 710);
  text("参考系  " + record.site.datum, 56, at + 193, 17, muted, 590);
  text(
    "等距圆柱投影  ·  NASA SVS",
    W - 56,
    portrait ? 1077 : 605,
    17,
    muted,
    580,
    "right",
  );
  return "着陆坐标";
}

function photos(page: Plate, frame: number) {
  const { portrait, W, assets, text, photo, fill } = page;
  const first = frame < 510;
  const asset = first ? assets.print : assets.crater;
  const motion = ease(frame, first ? 390 : 510, 119);
  const r: Rect = portrait
    ? { x: 56, y: 362, w: 608, h: 718 }
    : { x: 446, y: 122, w: 778, h: 470 };
  photo(asset, r, 1 + motion * 0.12, 0.48 + motion * 0.08, first ? 0.5 : 0.725);
  fill({ x: r.x, y: r.y + r.h - 39, w: r.w, h: 39 }, "#091518e8");
  text(
    first
      ? "AS11-40-5878  /  NASA · 奥尔德林"
      : "AS11-40-5954  /  NASA · 阿姆斯特朗",
    r.x + 17,
    r.y + r.h - 13,
    18,
    paper,
    640,
  );
  const top = portrait ? 150 : 192;
  text("1969  /  月面舱外活动", 56, top, 22, gold, 650);
  if (portrait) {
    text(first ? "月壤实验的靴印" : "小西撞击坑", 54, top + 78, 64, paper, 810);
  } else {
    text(first ? "月壤实验" : "小西", 54, top + 95, 77, paper, 810);
    text(first ? "的靴印" : "撞击坑", 54, top + 177, 77, paper, 810);
  }
  text(
    first ? "奥尔德林摄" : "阿姆斯特朗摄",
    56,
    portrait ? 304 : 432,
    24,
    muted,
    620,
  );
  return "历史照片";
}

function eventList(page: Plate, top: number, shown: number, x: number) {
  const { text, line, fill, W, portrait } = page;
  const spacing = portrait ? 49 : 58;
  for (const [i, event] of record.events.entries()) {
    const y = top + i * spacing;
    const visible = i <= shown;
    const color = visible ? paper : "#637a79";
    line(
      [
        [x, y + 12],
        [W - 56, y + 12],
      ],
      rule,
    );
    if (i === shown) fill({ x: x, y: y - 16, w: 4, h: 25 }, gold);
    text(
      event.utc.slice(5, 16).replace("T", "  "),
      x + 11,
      y,
      20,
      i === shown ? gold : color,
      700,
      "left",
      176,
    );
    text(event.label, W - 56, y, 21, color, 640, "right", 140);
  }
}

function traverse(page: Plate, frame: number) {
  const { ctx, portrait, W, assets, text, outline, crop, fill, line, dot } =
    page;
  const r: Rect = portrait
    ? { x: 56, y: 215, w: 608, h: 607 }
    : { x: 56, y: 198, w: 671, h: 397 };
  const area = portrait
    ? { x: 170, y: 197, w: 1005, h: 962 }
    : { x: 365, y: 434, w: 806, h: 471 };
  const scale = Math.min(r.w / area.w, r.h / area.h);
  const left = r.x + (r.w - area.w * scale) / 2,
    top = r.y + (r.h - area.h * scale) / 2;
  const map = (p: readonly number[]): Point => [
    left + (p[0]! - area.x) * scale,
    top + (p[1]! - area.y) * scale,
  ];
  fill(r, "#f7f6ef");
  crop(r, () => {
    ctx.drawImage(
      assets.traverse,
      area.x,
      area.y,
      area.w,
      area.h,
      left,
      top,
      area.w * scale,
      area.h * scale,
    );
    const points = record.figure.eastTrace.map(map);
    const visible = ease(frame, 642, 150) * (points.length - 1);
    const whole = Math.floor(visible);
    const begin = points[whole]!,
      end = points[whole + 1] ?? begin;
    const t = visible - whole;
    const tip: Point = [
      begin[0] + (end[0] - begin[0]) * t,
      begin[1] + (end[1] - begin[1]) * t,
    ];
    line([...points.slice(0, whole + 1), tip], "#b44823", 2.6);
    const [x, y] = map(record.figure.landing);
    dot(x, y, 4.5, "#b44823");
    if (!portrait) {
      const bar =
        (record.figure.scaleEnd[0]! - record.figure.scaleStart[0]!) * scale;
      const x = r.x + 18,
        y = r.y + r.h - 23;
      fill({ x: x - 5, y: y - 25, w: bar + 18, h: 41 }, "#fffffff0");
      line(
        [
          [x, y - 4],
          [x, y],
          [x + bar, y],
          [x + bar, y - 4],
        ],
        "#263738",
        2,
      );
      text(record.figure.scaleM + " m", x, y - 7, 16, "#263738", 700);
    }
  });
  outline(r, rule);
  text(
    "朝小西撞击坑走去",
    54,
    portrait ? 162 : 160,
    portrait ? 56 : 57,
    paper,
    820,
  );
  text(
    "NASA SP-214  图 3-16  ·  图中可见路段",
    56,
    portrait ? 850 : 619,
    18,
    muted,
    590,
  );
  const x = portrait ? 56 : 784,
    labelY = portrait ? 895 : 224;
  text("任务时间线  /  UTC", x, labelY, 22, gold, 700);
  eventList(
    page,
    labelY + (portrait ? 37 : 66),
    Math.min(4, Math.floor((frame - 630) / 49)),
    x,
  );
  return "步行路线";
}

function facts(page: Plate, frame: number) {
  const { ctx, portrait, W, text, fill, line, outline, crop } = page;
  const metrics = [
    [record.distanceM, "米", "登月舱至全景站 5"],
    [record.craterDiameterM, "米", "小西撞击坑直径"],
    [record.samplesKg, "千克", "任务带回的月球样品"],
  ] as const;
  text("现场尺度", 54, portrait ? 204 : 202, portrait ? 77 : 83, paper, 820);
  text("范围、尺寸与任务样品", 56, portrait ? 267 : 261, 23, muted, 570);
  for (const [i, [value, unit, label]] of metrics.entries()) {
    const x = portrait ? 56 : 56 + i * 393,
      y = portrait ? 329 + i * 230 : 341;
    const w = portrait ? 608 : 383,
      h = portrait ? 194 : 204;
    const show = ease(frame, 903 + i * 30, 44);
    ctx.save();
    ctx.shadowColor = "#03060c";
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 12;
    fill({ x, y, w, h }, "#151d2b");
    ctx.restore();
    const material = ctx.createLinearGradient(x, y, x + w, y + h);
    material.addColorStop(0, i === 2 ? "#4a333b" : "#273247");
    material.addColorStop(0.53, "#182834");
    material.addColorStop(1, "#101821");
    ctx.fillStyle = material;
    ctx.fillRect(x, y, w, h);
    crop({ x, y, w, h }, () => {
      const shine = x - w * 0.4 + w * 1.7 * show;
      const glow = ctx.createLinearGradient(
        shine - w * 0.28,
        y,
        shine,
        y + h * 0.73,
      );
      glow.addColorStop(0, "#ffb48e00");
      glow.addColorStop(0.48, "#e8af9740");
      glow.addColorStop(1, "#ffb48e00");
      ctx.globalAlpha = Math.sin(Math.PI * show);
      ctx.fillStyle = glow;
      ctx.fillRect(x, y, w, h);
    });
    outline({ x, y, w, h }, "#a7bad04a");
    line(
      [
        [x, y],
        [x + w * show, y],
      ],
      gold,
      3,
    );
    const labelY = y + 149;
    text(
      String(value),
      x + 20,
      y + 100,
      portrait ? 88 : 87,
      gold,
      760,
      "left",
      210,
    );
    text(unit, x + 243, y + 95, 26, paper, 700);
    text(label, x + 23, labelY, 23, paper, 650);
  }
  text(
    "NASA 初步科学报告  /  任务样品统计",
    W - 56,
    portrait ? 1108 : 604,
    17,
    muted,
    620,
    "right",
  );
  return "关键事实";
}

function sources(page: Plate) {
  const { ctx, portrait, W, assets, text, fill, line } = page;
  const r = portrait ? 154 : 168,
    x = portrait ? W - 227 : 1008,
    y = portrait ? 347 : 299;
  ctx.drawImage(assets.disc, x - r, y - r, 2 * r, 2 * r);
  const heading = portrait ? 160 : 204;
  text(
    "从静海返回地球",
    54,
    heading,
    portrait ? 58 : 64,
    paper,
    820,
    "left",
    portrait ? 608 : 762,
  );
  text("1969 年 7 月 24 日 16:50 UTC", 56, heading + 55, 25, gold, 670);
  const label = portrait ? 559 : 362;
  text("资料与影像", 56, label, 32, paper, 740);
  const credits = [
    "着陆坐标  NASA NSSDCA · LRO",
    "月面底图  NASA SVS · LROC / LOLA",
    "现场照片  NASA · 奥尔德林、阿姆斯特朗",
    "步行路线  NASA SP-214 · 图 3-16",
    "任务时间  NASA NSSDCA · 月球活动记录",
  ];
  for (const [i, title] of credits.entries()) {
    const y = label + 47 + i * (portrait ? 75 : 38);
    line(
      [
        [56, y - 25],
        [portrait ? W - 56 : 724, y - 25],
      ],
      rule,
    );
    text(title, 56, y, portrait ? 23 : 21, muted, 610);
  }
  fill({ x: 56, y: portrait ? 1010 : 605, w: 38, h: 3 }, gold);
  return "档案来源";
}

export default documentScene((page, frame) => {
  if (frame < 150) return overview(page, frame);
  if (frame < 390) return region(page, frame);
  if (frame < 630) return photos(page, frame);
  if (frame < 900) return traverse(page, frame);
  if (frame < 1170) return facts(page, frame);
  return sources(page);
});
