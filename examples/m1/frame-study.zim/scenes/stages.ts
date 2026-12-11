import { chapter, ease, grid, ink, muted, teal } from "./sheet.js";
import { experiment as study } from "./data.js";

export default chapter(
  "单轮剖面",
  false,
  ({ portrait, W, text, rect, line }, frame) => {
    text(
      "一轮渲染，时间花在哪？",
      56,
      portrait ? 188 : 171,
      portrait ? 48 : 62,
      ink,
      750,
    );
    text(
      study.detail.height + "p · 双路 · 第 " + study.detail.round + " 轮实测",
      56,
      portrait ? 252 : 226,
      25,
      muted,
    );
    const total = study.phases.reduce((sum, p) => sum + p.ms, 0);
    const colors = ["#719987", teal, "#b5d34e", "#819899"];
    const y = portrait ? 390 : 322,
      length = W - 112,
      h = portrait ? 71 : 68;
    const time = ease(frame, 5, 156) * total;
    let cursor = 0;
    for (const [i, phase] of study.phases.entries()) {
      const x = 56 + (length * cursor) / total;
      rect(x, y, (length * phase.ms) / total, h, colors[i]!);
      const cellX = portrait ? 56 : 56 + i * 294,
        cellY = portrait ? 559 + i * 128 : 483;
      line(cellX, cellY, portrait ? W - 56 : cellX + 258, cellY, grid);
      rect(cellX, cellY + 21, 13, 13, colors[i]!);
      text(phase.label, cellX + 25, cellY + 36, 24, ink, 600);
      text(
        study.formatTime(phase.ms) + " " + study.input.timeUnit,
        portrait ? W - 56 : cellX,
        cellY + (portrait ? 39 : 92),
        portrait ? 36 : 34,
        teal,
        700,
        portrait ? "right" : "left",
      );
      cursor += phase.ms;
    }
    const x = 56 + (length * time) / total;
    line(x, y - 11, x, y + h + 9, ink, 3);
    text("0", 56, y - 21, 19, muted);
    text(
      "合计 " + study.formatTime(total) + " " + study.input.timeUnit,
      W - 56,
      y - 21,
      19,
      muted,
      500,
      "right",
    );
    text(
      "色带按四段计时的占比分配，段间空隙未计入。",
      56,
      portrait ? 1140 : 620,
      21,
      muted,
    );
  },
);
