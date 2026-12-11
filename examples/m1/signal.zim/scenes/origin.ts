import { frameRandom } from "/@zimotion/v1/clock.js";
import { ease, orange, shot, soft, white } from "./stage.js";

const particles = Array.from({ length: 390 }, (_, i) => {
  const angle = frameRandom(0, "angle-" + i) * Math.PI * 2;
  const radius = 0.18 + 0.82 * Math.sqrt(frameRandom(0, "radius-" + i));
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
    destination: frameRandom(0, "destination-" + i) - 0.5,
    size: 0.7 + frameRandom(0, "size-" + i) * 1.8,
  };
});

export default shot(0, ({ ctx, W, H, portrait, dot, trail, text }, frame) => {
  const cx = W / 2;
  const cy = H * (portrait ? 0.47 : 0.48);
  const span = W - 160;
  const build = ease(frame, 0, 74);
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, W * 0.54);
  gradient.addColorStop(0, "#283452");
  gradient.addColorStop(1, "#0b101a");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 80, W, H - 146);

  for (const [index, point] of particles.entries()) {
    const offset = 1 - build;
    const angle = offset * 1.5;
    const x =
      cx +
      (point.x * Math.cos(angle) - point.y * Math.sin(angle)) *
        (span / 1.95) *
        offset +
      point.destination * span * build;
    const y =
      cy +
      (point.x * Math.sin(angle) + point.y * Math.cos(angle)) *
        (portrait ? 370 : 244) *
        offset;
    ctx.globalAlpha = 0.25 + 0.58 * offset;
    dot(x, y, point.size, index % 3 ? "#9cb7ff" : orange);
  }
  ctx.globalAlpha = 1;
  const reveal = ease(frame, 29, 40);
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - (span * reveal) / 2, cy - 158, span * reveal, 154);
  ctx.clip();
  text(
    "ZiMotion",
    cx,
    cy - 35,
    portrait ? 106 : 146,
    white,
    820,
    "center",
    span,
  );
  ctx.restore();
  trail(
    [
      [cx - (span * build) / 2, cy],
      [cx + (span * build) / 2, cy],
    ],
    orange,
    2,
  );
  ctx.globalAlpha = ease(frame, 57, 29);
  text(
    "每一帧，都可定位",
    cx,
    cy + 79,
    portrait ? 38 : 46,
    white,
    685,
    "center",
  );
  text("为程序化创作而生", cx, cy + 133, 22, soft, 520, "center");
});
