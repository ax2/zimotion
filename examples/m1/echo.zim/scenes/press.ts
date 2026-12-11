import { defineScene } from "/@zimotion/v1/scene.js";
import { compileMotion } from "/@zimotion/v1/motion.js";
import score from "../assets/motion.json" with { type: "json" };

const motion = compileMotion(score);
const canvas = document.body.appendChild(document.createElement("canvas"));
canvas.style.display = "block";
const brush = canvas.getContext("2d")!;

export default defineScene(({ frame, timeSeconds }) => {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  const portrait = innerHeight > innerWidth;
  const unit = Math.min(innerWidth, innerHeight);
  const dark = frame >= 210 && frame < 330;
  brush.fillStyle = dark ? "#20231f" : "#f4efdf";
  brush.fillRect(0, 0, innerWidth, innerHeight);
  const cx = innerWidth * (portrait ? 0.52 : 0.775);
  const cy = innerHeight * (portrait ? 0.73 : 0.51);
  const accent = motion.sample("accent", frame);
  const radius = unit * (portrait ? 0.3 : 0.27) * (1 + 0.065 * accent);
  brush.save();
  brush.translate(cx, cy);
  brush.rotate(-0.3 + 0.12 * Math.sin(timeSeconds * 0.65));
  const echo = motion.sample("ink-breath", frame);
  // Each offset impression has a varying aperture, like a stack of printing plates.
  for (let i = 0; i < 23; i++) {
    const f = i / 22;
    brush.beginPath();
    brush.ellipse(
      (f - 0.5) * radius * 0.65,
      (f - 0.5) * radius * 0.51,
      radius * (1 - 0.34 * f),
      radius * (0.4 + 0.2 * echo + 0.29 * f),
      f * 0.6,
      -0.95 + f * 0.33,
      Math.PI * 1.52 + f * 0.28,
    );
    brush.strokeStyle =
      i >= 16 ? (dark ? "#f2eada" : "#282a24") : dark ? "#ffa37e" : "#bd462a";
    brush.lineWidth =
      unit * (i % 7 === 0 ? 0.0055 : 0.0023) * (1 + 0.6 * accent);
    brush.stroke();
  }
  brush.restore();
  const y = innerHeight * 0.925;
  brush.fillStyle = dark ? "#777a6d" : "#bbb9a7";
  brush.fillRect(
    innerWidth * 0.075,
    y,
    innerWidth * 0.85,
    Math.max(1, unit * 0.002),
  );
  brush.fillStyle = dark ? "#ffa37e" : "#bd462a";
  brush.fillRect(
    innerWidth * 0.075,
    y,
    (innerWidth * 0.85 * (frame + 1)) / 600,
    Math.max(1, unit * 0.004),
  );
});
