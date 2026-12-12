import { chapter, ease, ink, muted, teal, grid } from "./sheet.js";
import { experiment as study } from "./data.js";

export default chapter(
  "实验设计",
  false,
  ({ portrait, margin, W, text, line, rect }, frame) => {
    text(
      "同一段影像，重复测量。",
      margin,
      portrait ? 192 : 183,
      portrait ? 54 : 65,
      ink,
      750,
    );
    const cards = [
      [String(study.frames), "帧", "同一个 Mixed 工程"],
      [
        String(new Set(study.rows.map((r) => r.height)).size),
        "种分辨率",
        study.rows
          .filter((r) => r.workers === 1)
          .map((r) => r.height + "p")
          .join(" / "),
      ],
      [String(study.rounds), "次冷启动", "每种配置独立运行"],
    ];
    cards.forEach(([value, unit, caption], i) => {
      const x = portrait ? margin : margin + i * 389,
        y = portrait ? 270 + i * 241 : 275,
        w = portrait ? W - 2 * margin : 358;
      const show = ease(frame, 8 + i * 24, 44);
      line(x, y, x + w, y, grid, 2);
      rect(x, y, w * show, 3, teal);
      text(
        value!,
        x,
        y + (portrait ? 123 : 134),
        portrait ? 107 : 118,
        teal,
        750,
      );
      text(unit!, x + (i === 0 ? 163 : 94), y + 100, 26, ink, 600);
      text(caption!, x, y + (portrait ? 179 : 205), 25, muted, 500);
    });
    text(study.input.machine, margin, portrait ? 1115 : 605, 24, muted, 500);
  },
);
