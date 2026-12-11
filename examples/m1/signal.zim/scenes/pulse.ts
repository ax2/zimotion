import { ease, orange, shot, white } from "./stage.js";

export default shot(660, ({ ctx, W, H, portrait, text, trail }, frame) => {
  const y = portrait ? 719 : 350;
  const glow = ctx.createLinearGradient(0, y - 260, W, y + 260);
  glow.addColorStop(0, "#0b101a");
  glow.addColorStop(0.55, "#442238");
  glow.addColorStop(1, "#b65333");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 80, W, H - 147);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 82, W, H - 149);
  ctx.clip();
  for (let index = 0; index < 20; index++) {
    const offset = index - 9.5;
    const points = Array.from({ length: 105 }, (_, step) => {
      const x = (step / 104) * W;
      const wave = Math.sin((x / W) * 7.2 - frame * 0.055 + index * 0.12);
      return [
        x,
        y +
          offset * (portrait ? 31 : 21) +
          wave * (42 + 6 * index) +
          (x / W - 0.5) * 180,
      ] as const;
    });
    trail(points, index % 4 ? "#ff9c6d70" : "#ffe7bdc9", index % 4 ? 1 : 2);
  }
  const sweep = ease(frame, 6, 90);
  const x = -W + W * 2.45 * sweep;
  ctx.fillStyle = "#ffae692a";
  ctx.beginPath();
  ctx.moveTo(x - 108, 80);
  ctx.lineTo(x, 80);
  ctx.lineTo(x + 420, H - 65);
  ctx.lineTo(x + 210, H - 65);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = "#100e1ccd";
  const panelY = portrait ? 266 : 255;
  ctx.fillRect(56, panelY, portrait ? 608 : 530, 200);
  ctx.globalAlpha = 0.68 + ease(frame, 15, 25) * 0.32;
  text("程序化创作", 78, panelY + 44, 20, orange, 670);
  text(
    "节奏，写进帧里。",
    76,
    panelY + 120,
    portrait ? 59 : 54,
    white,
    800,
    "left",
    portrait ? 550 : 488,
  );
  text("扫光、色带与切镜统一按帧求值。", 80, panelY + 167, 20, white, 510);
});
