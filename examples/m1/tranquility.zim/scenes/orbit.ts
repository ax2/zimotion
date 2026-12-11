import { frameRandom } from "/@zimotion/v1/clock.js";
import type { Plate } from "./plate.js";

const turn = Math.PI * 2;
const moteField = Array.from({ length: 205 }, (_, i) => ({
  phase: frameRandom(0, "phase-" + i) * turn,
  lane: frameRandom(0, "lane-" + i),
  trace: frameRandom(0, "trace-" + i),
  depth: frameRandom(0, "depth-" + i),
  glow: i % 6 === 0,
}));
const tilt = -0.3;

function point(angle: number, radius: number, fullness: number) {
  const a = Math.cos(angle) * radius,
    b = Math.sin(angle) * radius * fullness;
  return [
    a * Math.cos(tilt) - b * Math.sin(tilt),
    a * Math.sin(tilt) + b * Math.cos(tilt),
  ] as const;
}

export function volume(page: Plate, x: number, y: number, r: number) {
  const { ctx, W, H } = page;
  const deep = ctx.createRadialGradient(
    x + r * 0.01,
    y - r * 0.29,
    0,
    x,
    y,
    r * 2.1,
  );
  deep.addColorStop(0, "#524663");
  deep.addColorStop(0.37, "#25334c");
  deep.addColorStop(0.67, "#111723");
  deep.addColorStop(1, "#090d16");
  ctx.fillStyle = deep;
  ctx.fillRect(0, 0, W, H);
  const violet = ctx.createRadialGradient(
    x + r * 0.67,
    y + r * 0.39,
    r * 0.11,
    x + r * 0.67,
    y + r * 0.39,
    r * 1.62,
  );
  violet.addColorStop(0, "#9f5a8a66");
  violet.addColorStop(0.45, "#76416a32");
  violet.addColorStop(1, "#622f6700");
  ctx.fillStyle = violet;
  ctx.fillRect(0, 0, W, H);
  const amber = ctx.createRadialGradient(
    x - r * 0.66,
    y - r * 0.32,
    0,
    x,
    y,
    r * 1.61,
  );
  amber.addColorStop(0, "#f1c88985");
  amber.addColorStop(0.66, "#ad765e2e");
  amber.addColorStop(0.84, "#995f8222");
  amber.addColorStop(1, "#ffbc7a00");
  ctx.fillStyle = amber;
  ctx.fillRect(0, 0, W, H);
}

export function orbit(
  page: Plate,
  x: number,
  y: number,
  r: number,
  frame: number,
  front: boolean,
) {
  const { ctx, line, dot } = page;
  const phase = frame * 0.013;
  const first = front ? 0 : Math.PI,
    last = first + Math.PI;
  ctx.save();
  ctx.translate(x, y);
  const colors = ["#d19789aa", "#e4b57885", "#7a95db75", "#b07aa8a0"];
  for (let lane = 0; lane < 4; lane++) {
    const radius = r * (1.22 + lane * 0.066);
    const steps = 75;
    const points = Array.from({ length: steps + 1 }, (_, i) => {
      const a = first + ((last - first) * i) / steps;
      return point(
        a,
        radius,
        0.31 + lane * 0.021 + 0.035 * Math.cos(a * 2 + phase),
      );
    });
    line(points, colors[lane]!, lane === 1 ? 1.2 : 0.8);
    const peak = first + (0.45 + 0.29 * Math.sin(phase + lane * 1.2)) * Math.PI;
    const detail = Array.from({ length: 30 }, (_, i) => {
      const a = peak - 0.31 + i * 0.021;
      return point(
        a,
        radius,
        0.31 + lane * 0.021 + 0.035 * Math.cos(a * 2 + phase),
      );
    });
    line(detail, lane % 2 ? "#ffe1ae88" : "#e4b6ef9b", 2);
  }
  for (const mote of moteField) {
    const a = (mote.phase + phase * (0.38 + mote.depth * 0.47)) % turn;
    if (a < Math.PI !== front) continue;
    const radius = r * (1.14 + mote.lane * 0.43);
    const [px, py] = point(a, radius, 0.32 + mote.trace * 0.13);
    const opacity = (front ? 0.82 : 0.49) * (0.35 + 0.65 * mote.depth);
    ctx.globalAlpha = opacity;
    if (mote.glow) {
      const size = 2.7 + 7 * mote.depth;
      const light = ctx.createRadialGradient(px, py, 0, px, py, size);
      light.addColorStop(0, mote.lane < 0.66 ? "#ffe2b8d7" : "#ece2ffe2");
      light.addColorStop(0.25, mote.lane < 0.66 ? "#dd8b5d90" : "#ad98dc9a");
      light.addColorStop(1, "#c589df00");
      ctx.fillStyle = light;
      ctx.fillRect(px - size, py - size, size * 2, size * 2);
    } else {
      dot(
        px,
        py,
        0.55 + mote.depth * 1.4,
        mote.lane < 0.63 ? "#ffd39c" : "#b5c6ff",
      );
    }
  }
  ctx.restore();
}
