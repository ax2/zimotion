import { chapter, ease, ink, lime, pale, paper } from "./sheet.js";
import { experiment as study } from "./data.js";

export default chapter(
  "实验问题",
  true,
  ({ portrait, margin, W, text, rect, line, ctx }, frame) => {
    const lead = portrait ? 120 : 124;
    const y = portrait ? 250 : 252;
    for (const [i, title] of study.input.title.entries()) {
      text(
        title,
        margin + (1 - ease(frame, 0, 32)) * 14,
        y + i * lead,
        portrait ? 86 : 106,
        paper,
        800,
        "left",
        portrait ? W - 2 * margin : 585,
      );
    }
    text(
      "同一段 " + study.frames + " 帧影像",
      margin,
      y + lead + 85,
      30,
      lime,
      620,
    );
    text(
      "比较单路与双路采集的耗时和内存。",
      margin,
      y + lead + 136,
      24,
      pale,
      460,
      "left",
      560,
    );
    const gx = portrait ? 96 : 730,
      gy = portrait ? 748 : 202;
    ctx.save();
    ctx.translate(gx, gy);
    for (let i = 0; i < 6; i++) {
      const offset = i * 23,
        pulse = ease(frame, i * 8, 60);
      ctx.save();
      ctx.transform(
        1,
        -0.27,
        0.38,
        0.82,
        offset,
        offset * (portrait ? 0.9 : 1),
      );
      rect(0, 0, 250, 175, i === 5 ? lime : ink);
      ctx.strokeStyle = pale;
      ctx.lineWidth = 2;
      ctx.strokeRect(0, 0, 250, 175);
      for (let j = 0; j < 8; j++)
        rect(j * 30 + 10, 9, 15, 6, i === 5 ? ink : pale);
      line(0, 30, 250, 30, i === 5 ? ink : pale);
      if (i === 5) {
        text("FRAME", 18, 76, 22, ink, 650);
        text(
          String(Math.round((study.frames - 1) * pulse)).padStart(2, "0"),
          15,
          151,
          76,
          ink,
          750,
        );
      }
      ctx.restore();
    }
    ctx.restore();
  },
);
