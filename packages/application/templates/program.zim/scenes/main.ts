// Start here. Change the drawing freely. The output sizes and inputs live in zimotion.json.
import { defineCanvas, fitText } from "/@zimotion/v1/canvas.js";

export default defineCanvas(
  (c, { view, inputs, progress, timeSeconds, output }) => {
    const { width, height, safe, cx, cy, short } = view;
    const accent = String(inputs?.accent);
    if (!/^#[\da-f]{6}$/iu.test(accent))
      throw new Error("Use a six-digit hex accent such as #ffa74f");
    const pose =
      output?.kind === "image" ? 1 : 1 - (1 - Math.min(1, progress * 3)) ** 4;
    const phase = timeSeconds * Number(inputs?.energy);
    const light = c.createRadialGradient(cx, cy, 0, cx, cy, short * 0.9);
    light.addColorStop(0, "#100d29");
    light.addColorStop(0.7, "#28183e");
    light.addColorStop(1, "#080b19");
    c.fillStyle = light;
    c.fillRect(0, 0, width, height);

    // Replace this layer with your composition, data, or asset drawing calls.
    for (let i = 0; i < 44; i++) {
      const u = i / 44;
      c.strokeStyle = i % 3 ? accent : "#7dbaff";
      c.globalAlpha = (0.15 + 0.45 * u) * pose;
      c.lineWidth = short * (0.00065 + 0.0012 * u * u);
      c.beginPath();
      c.ellipse(
        cx,
        cy,
        short * (0.44 + u * 0.57),
        short * (0.34 + 0.11 * u),
        0.52 * Math.sin(3 * u + phase * 0.36),
        0,
        Math.PI * 2,
      );
      c.stroke();
    }
    c.globalAlpha = pose;
    c.fillStyle = "#fff4e8";
    const band = Math.min(safe.width, short * 1.01);
    fitText(
      c,
      String(inputs?.title),
      {
        x: cx - band / 2,
        y: cy - short * 0.208,
        width: band,
        height: short * 0.32,
      },
      {
        family: '"Noto Sans CJK SC","Microsoft YaHei",sans-serif',
        weight: 750,
        min: Math.ceil(short * 0.028),
        max: Math.ceil(short * 0.154),
        maxLines: 3,
      },
    );
    c.fillStyle = accent;
    fitText(
      c,
      String(inputs?.subtitle),
      {
        x: cx - band / 2,
        y: cy + short * 0.116,
        width: band,
        height: short * 0.119,
      },
      {
        family: "system-ui, sans-serif",
        min: Math.ceil(short * 0.025),
        max: Math.ceil(short * 0.052),
        maxLines: 2,
      },
    );
  },
);
