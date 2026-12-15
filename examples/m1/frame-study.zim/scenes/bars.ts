import { chapter, ease, ink, grid, muted, teal } from "./sheet.js";
import { experiment as study } from "./data.js";

export default chapter(
  "采集耗时",
  false,
  ({ portrait, margin, W, text, line, rect }, frame) => {
    text(
      "双路采集节约了多少时间？",
      margin,
      portrait ? 186 : 170,
      portrait ? 47 : 58,
      ink,
      750,
    );
    text(
      "同一配置 " + study.rounds + " 轮采集耗时的中位数，越短越快。",
      margin,
      portrait ? 243 : 220,
      22,
      muted,
    );
    const left = portrait ? 158 : 237,
      right = W - (portrait ? 158 : 187);
    const y0 = portrait ? 405 : 307,
      spacing = portrait ? 149 : 69,
      bar = portrait ? 38 : 28;
    const maximum = Math.max(...study.rows.map((r) => r.ms));
    const power = 10 ** Math.floor(Math.log10(maximum / 4));
    const step =
      ([1, 2, 2.5, 5, 10].find((n) => n * power >= maximum / 4) ?? 10) * power;
    const ticks = Math.ceil(maximum / step),
      axis = ticks * step;
    for (let i = 0; i <= ticks; i++) {
      const x = left + ((right - left) * i) / ticks;
      line(x, y0 - 20, x, y0 + 3 * spacing + bar + 7, grid);
      text(
        String(Number(study.formatTime(step * i))),
        x,
        y0 + 3 * spacing + bar + 42,
        19,
        muted,
        500,
        "center",
      );
    }
    for (const [i, row] of study.rows.entries()) {
      const y = y0 + i * spacing;
      if (portrait) {
        text(row.height + "p", margin, y + 10, 23, ink, 700);
        text(row.workers + " 路", margin, y + 38, 19, muted);
      } else {
        text(row.height + "p", margin, y + 22, 24, ink, 700);
        text(row.workers + " 路", 155, y + 21, 19, muted);
      }
      const displayed = row.ms * ease(frame, 8 + i * 8, 83);
      const width = ((right - left) * displayed) / axis;
      rect(left, y, width, bar, row.workers === 1 ? "#789287" : teal);
      text(
        study.formatTime(displayed) + " " + study.input.timeUnit,
        left + width + 10,
        y + bar - 3,
        portrait ? 18 : 21,
        ink,
        650,
        "left",
        139,
      );
    }
    text(
      "采集耗时（" + study.input.timeUnit + "）",
      left,
      portrait ? 1050 : 621,
      21,
      muted,
    );
  },
);
