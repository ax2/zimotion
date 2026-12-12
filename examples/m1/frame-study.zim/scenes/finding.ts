import { chapter, ease, lime, pale, paper } from "./sheet.js";
import { experiment as study } from "./data.js";

export default chapter(
  "实验结论",
  true,
  ({ portrait, margin, W, text, line }, frame) => {
    const timeChange =
      study.savedMs > 0 ? "减少" : study.savedMs < 0 ? "增加" : "变化";
    const memoryChange =
      study.changeMiB > 0 ? "增加" : study.changeMiB < 0 ? "减少" : "变化";
    text(
      "在这台机器上",
      margin,
      portrait ? 202 : 165,
      portrait ? 55 : 59,
      paper,
      750,
    );
    text(
      study.detail.height + "p 双路采集时间" + timeChange,
      margin,
      portrait ? 321 : 252,
      31,
      pale,
      550,
    );
    const value =
      study.formatTime(Math.abs(study.savedMs)) + " " + study.input.timeUnit;
    text(
      value,
      margin + (1 - ease(frame, 0, 42)) * 23,
      portrait ? 510 : 408,
      portrait ? 132 : 148,
      lime,
      780,
      "left",
      W - 2 * margin,
    );
    line(
      margin,
      portrait ? 598 : 461,
      W - margin,
      portrait ? 598 : 461,
      "#647c70",
      2,
    );
    text(
      "进程组峰值提交内存" +
        memoryChange +
        " " +
        Math.abs(study.changeMiB).toFixed(0) +
        " MiB",
      margin,
      portrait ? 699 : 531,
      portrait ? 32 : 36,
      paper,
      620,
    );
    text(
      "取每组 " + study.rounds + " 轮的中位数，仅比较本次基准。",
      margin,
      portrait ? 776 : 583,
      23,
      pale,
    );
    text(
      study.input.reference,
      margin,
      portrait ? 1075 : 629,
      20,
      pale,
      500,
      "left",
      W - 2 * margin,
    );
  },
);
