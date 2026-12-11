import { ease, orange, shot, soft, white } from "./stage.js";

export default shot(810, ({ ctx, W, H, portrait, text, trail }, frame) => {
  const cx = W / 2;
  const cy = H * 0.49;
  const glow = ctx.createRadialGradient(
    cx,
    cy + 20,
    10,
    cx,
    cy,
    portrait ? 465 : 471,
  );
  glow.addColorStop(0, "#2e2334");
  glow.addColorStop(1, "#0b101a");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 80, W, H - 147);
  const size = 58,
    y = cy - 158;
  const s = ease(frame, 0, 32);
  ctx.save();
  ctx.translate(cx, y + 12 * (1 - s));
  ctx.rotate((Math.PI / 4) * s);
  const outline = [
    [-size / 2, -size / 2],
    [size / 2, -size / 2],
    [size / 2, size / 2],
    [-size / 2, size / 2],
    [-size / 2, -size / 2],
  ] as const;
  trail(outline, orange, 3);
  trail(
    [
      [0, -20],
      [0, 20],
      [20, 20],
    ],
    orange,
    4,
  );
  ctx.restore();
  text("ZiMotion", cx, cy + 19, portrait ? 111 : 130, white, 820, "center");
  text(
    "从第一帧，做出自己的作品。",
    cx,
    cy + 86,
    portrait ? 30 : 34,
    soft,
    570,
    "center",
  );
  const commandWidth = 338,
    commandY = cy + 116;
  ctx.fillStyle = "#302031";
  ctx.fillRect(cx - commandWidth / 2, commandY, commandWidth, 55);
  ctx.strokeStyle = "#ba724e";
  ctx.lineWidth = 2;
  ctx.strokeRect(cx - commandWidth / 2, commandY, commandWidth, 55);
  text(
    "pnpm zimotion help",
    cx,
    commandY + 36,
    23,
    orange,
    700,
    "center",
    commandWidth - 24,
  );
});
