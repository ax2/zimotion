import { chapter, ease, ink, lime, pale, paper, teal } from "./sheet.js";
import { experiment as study } from "./data.js";

export default chapter(
  "任务分配",
  true,
  ({ portrait, margin, W, text, line, dot, rect }, frame) => {
    text(
      "把帧分成两段。",
      margin,
      portrait ? 190 : 170,
      portrait ? 60 : 70,
      paper,
      760,
    );
    text(
      "两名 Worker 同时采集，再按原帧号合并。",
      margin,
      portrait ? 254 : 227,
      24,
      pale,
      500,
    );
    const left = portrait ? 125 : 265,
      right = W - (portrait ? 125 : 255),
      mid = portrait ? 678 : 420,
      gap = portrait ? 120 : 70;
    const split = Math.floor(study.frames / 2),
      sourceX = margin,
      endX = W - margin;
    line(sourceX, mid, left - 22, mid, pale, 3);
    line(left - 22, mid - gap, left - 22, mid + gap, pale, 3);
    line(right + 22, mid - gap, right + 22, mid + gap, pale, 3);
    line(right + 22, mid, endX, mid, pale, 3);
    for (let i = 0; i < 2; i++) {
      const y = mid + (i === 0 ? -gap : gap);
      line(left - 22, y, right + 22, y, teal, 4);
      const progress = ease(frame, 16 + i * 6, 130);
      line(left, y, left + (right - left) * progress, y, lime, 6);
      dot(left + (right - left) * progress, y, 9, lime);
      text("Worker " + (i + 1), left, y - 30, 27, paper, 650);
      text(
        (i === 0 ? "0 – " + (split - 1) : split + " – " + (study.frames - 1)) +
          " 帧",
        right,
        y - 30,
        22,
        pale,
        500,
        "right",
      );
    }
    rect(sourceX, mid - 5, 10, 10, lime);
    rect(endX - 10, mid - 5, 10, 10, lime);
    text("分配", sourceX, mid + 42, 19, pale);
    text("归序", endX, mid + 42, 19, pale, 500, "right");
    text(
      "基准程序按连续帧段分工，每帧保留原编号。",
      margin,
      portrait ? 1075 : 605,
      22,
      pale,
    );
  },
);
