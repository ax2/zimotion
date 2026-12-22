// Timing proof. Author the visual performance here without moving the voice track.
import { defineCanvas, fitText, paintCaptions } from "/@zimotion/v1/canvas.js";
export default defineCanvas(
  (c, { view, inputs, output, captions, audio, progress }) => {
    const { width, height, short } = view;
    const still = output?.kind === "image";
    const ink = c.createLinearGradient(0, 0, width, height);
    ink.addColorStop(0, "#0f1e2a");
    ink.addColorStop(1, "#121114");
    c.fillStyle = ink;
    c.fillRect(0, 0, width, height);
    c.fillStyle = "#fdf4df";
    fitText(
      c,
      String(inputs?.title),
      {
        x: width * 0.09,
        y: height * (still ? 0.24 : 0.14),
        width: width * 0.82,
        height: height * 0.5,
      },
      {
        min: Math.max(1, Math.round(short * 0.028)),
        max: Math.max(1, Math.round(short * 0.138)),
        maxLines: 3,
        family: '"Noto Sans CJK SC","Microsoft YaHei",sans-serif',
        weight: 700,
      },
    );
    if (still) return;
    c.fillStyle = "#e0b580";
    c.fillRect(
      width * 0.09,
      height * 0.67,
      width * 0.82 * progress,
      short * (0.002 + (audio?.rms ?? 0) * 0.06),
    );
    paintCaptions(c, captions?.cues ?? []);
  },
);
