import { blue, ease, orange, shot, soft, white } from "./stage.js";

const stats = [
  { value: "06", label: "镜头", hint: "时间轴按帧切镜", color: blue },
  { value: "30", label: "帧 / 秒", hint: "全片统一帧率", color: blue },
  { value: "900", label: "帧", hint: "覆盖完整 30 秒", color: orange },
];

export default shot(450, ({ ctx, portrait, W, text, trail, dot }, frame) => {
  text("成片规格", 56, portrait ? 179 : 182, 21, orange, 650);
  text("一条时间轴。", 54, portrait ? 276 : 270, 70, white, 780);
  for (const [index, stat] of stats.entries()) {
    const x = portrait ? 56 : 56 + 397 * index;
    const y = portrait ? 346 + index * 234 : 342;
    const width = portrait ? W - 112 : 365;
    const progress = ease(frame, 8 + index * 22, 47);
    ctx.fillStyle = "#151e31";
    ctx.fillRect(x, y, width, 181);
    trail(
      [
        [x, y],
        [x + width * progress, y],
      ],
      stat.color,
      3,
    );
    ctx.globalAlpha = progress;
    text(stat.value, x + 17, y + 98 + 12 * (1 - progress), 82, stat.color, 760);
    text(stat.label, x + 174, y + 92, 24, white, 600);
    text(stat.hint, x + 20, y + 150, 19, soft, 560);
    ctx.globalAlpha = 1;
  }
  const x = 56,
    y = portrait ? 1121 : 598;
  const lengths = [120, 150, 180, 210, 150, 90];
  let cursor = x;
  for (const length of lengths) {
    const end = cursor + ((W - 112) * length) / 900;
    trail(
      [
        [cursor, y],
        [end - 4, y],
      ],
      "#344466",
      7,
    );
    cursor = end;
  }
  const signal = x + (W - 112 - 4) * (0.5 + frame / 900);
  dot(signal, y, 5, orange);
});
