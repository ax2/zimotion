import { chapter, ease, grid, ink, muted, teal } from "./sheet.js";
import { experiment as study } from "./data.js";

export default chapter(
  "单轮剖面",
  false,
  ({ portrait, margin, W, text, rect, line }, frame) => {
    text(
      "一轮渲染，时间花在哪？",
      margin,
      portrait ? 188 : 171,
      portrait ? 48 : 62,
      ink,
      750,
    );
    text(
      study.detail.height + "p · 双路 · 第 " + study.detail.round + " 轮实测",
      margin,
      portrait ? 252 : 226,
      25,
      muted,
    );
    const total = study.phases.reduce((sum, p) => sum + p.ms, 0);
    const colors = ["#719987", teal, "#b5d34e", "#819899"];
    const y = portrait ? 390 : 322,
      length = W - 2 * margin,
      h = portrait ? 71 : 68;
    const time = ease(frame, 5, 156) * total;
    let cursor = 0;
    for (const [i, phase] of study.phases.entries()) {
      const x = margin + (length * cursor) / total;
      rect(x, y, (length * phase.ms) / total, h, colors[i]!);
      const cellX = portrait ? margin : margin + i * 291,
        cellY = portrait ? 559 + i * 128 : 483;
      line(cellX, cellY, portrait ? W - margin : cellX + 258, cellY, grid);
      rect(cellX, cellY + 21, 13, 13, colors[i]!);
      text(phase.label, cellX + 25, cellY + 36, 24, ink, 600);
      text(
        study.formatTime(phase.ms) + " " + study.input.timeUnit,
        portrait ? W - margin : cellX,
        cellY + (portrait ? 39 : 92),
        portrait ? 36 : 34,
        teal,
        700,
        portrait ? "right" : "left",
      );
      cursor += phase.ms;
    }
    const x = margin + (length * time) / total;
    line(x, y - 11, x, y + h + 9, ink, 3);
    text("0", margin, y - 21, 19, muted);
    text(
      "合计 " + study.formatTime(total) + " " + study.input.timeUnit,
      W - margin,
      y - 21,
      19,
      muted,
      500,
      "right",
    );
    text(
      "色带按四段计时的占比分配，段间空隙未计入。",
      margin,
      portrait ? 1140 : 620,
      21,
      muted,
    );
  },
);
