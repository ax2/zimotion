import { createAnimation } from "../../../../packages/core/src/animation.js";
import { defineScene } from "../../../../packages/core/src/scene.js";

const movement = createAnimation(
  [
    { frame: 0, value: 0.48 },
    { frame: 23, value: 0.75 },
  ],
  "ease-in-out",
);

export default defineScene(({ frame, durationFrames }) => {
  const canvas = document.createElement("canvas");
  const width = (canvas.width = innerWidth);
  const height = (canvas.height = innerHeight);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable");

  const background = ctx.createLinearGradient(0, 0, width, height);
  background.addColorStop(0, "#141022");
  background.addColorStop(1, "#28154d");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);
  for (let index = 0; index < 29; index++) {
    const phase = (index * Math.PI) / 18 + 0.035 * frame;
    const left =
      width * movement.evaluate(frame) + Math.cos(phase) * height * 0.34;
    const top = height * 0.51 + Math.sin(phase) * height * 0.35;
    ctx.beginPath();
    ctx.fillStyle = `rgba(185,136,255,${0.28 + index / 50})`;
    ctx.arc(left, top, height * (0.003 + index * 0.00042), 0, 2 * Math.PI);
    ctx.fill();
  }
  ctx.fillStyle = "#bd9fff";
  ctx.font = `${Math.round(width * 0.018)}px monospace`;
  ctx.fillText("ZIMOTION / TYPESCRIPT", width * 0.09, height * 0.35);
  ctx.fillStyle = "#f5ecff";
  ctx.font = `bold ${Math.round(width * 0.088)}px sans-serif`;
  ctx.fillText("Seek any", width * 0.085, height * 0.52);
  ctx.fillText("frame", width * 0.085, height * 0.69);
  ctx.fillStyle = "#d4b9ff";
  ctx.fillRect(
    width * 0.09,
    height * 0.79,
    width * 0.27 * ((frame + 1) / durationFrames),
    3,
  );
  document.querySelector("#scene")?.replaceChildren(canvas);
});
