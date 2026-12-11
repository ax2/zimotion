import { frameRandom } from "/@zimotion/v1/clock.js";
import { tau } from "./geometry.js";
import type { Vec } from "./geometry.js";

function ease(a: number, b: number, f: number) {
  const t = Math.max(0, Math.min(1, (f - a) / (b - a)));
  return t * t * t * (10 + t * (-15 + 6 * t));
}
function mix(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

export function take(frame: number, aspect: number) {
  const tall = aspect < 0.95;
  const end = frame >= 570;
  const cover = end && (aspect > 2 || Math.abs(aspect - 1) < 0.05);
  let pitch: number,
    yaw: number,
    distance: number,
    target: Vec,
    shift: readonly [number, number];
  if (frame < 120) {
    const t = ease(0, 119, frame);
    yaw = mix(0.48, 0.79, t);
    pitch = mix(0.32, 0.18, t);
    distance = mix(2.35, 3.65, t);
    target = [mix(1.19, 0.46, t), mix(0.78, 0.25, t), 0.34];
    shift = [0.13, -0.02];
  } else if (frame < 270) {
    const t = ease(120, 269, frame);
    yaw = mix(-0.74, -0.28, t);
    pitch = mix(0.12, 0.09, t);
    distance = mix(4.65, 3.91, t);
    target = [-0.15, 0.19, 0.47];
    shift = [0, 0];
  } else if (frame < 435) {
    const t = ease(270, 434, frame);
    yaw = mix(0.65, -0.37, t);
    pitch = mix(0.37, 0.18, t);
    distance = mix(7.3, 6.78, t);
    target = [0, 0.02, 0.03];
    shift = [0, 0];
  } else if (frame < 570) {
    const t = ease(435, 569, frame);
    yaw = mix(-0.55, -0.18, t);
    pitch = mix(0.04, 0.25, t);
    distance = mix(6.3, 7.3, t);
    target = [0, -0.17, 0.1];
    shift = [0, 0.085];
  } else {
    const t = ease(570, 694, frame);
    yaw = mix(0.56, 0.28, t);
    pitch = mix(0.22, 0.17, t);
    distance = mix(8.7, 7.5, t);
    target = [0, 0.04, 0];
    shift = tall || (cover && aspect < 1.2) ? [0, -0.24] : [0.41, 0.03];
  }
  if (tall || aspect < 1.15) distance += frame >= 270 ? 1.45 : 0.37;
  const eye: Vec = [
    target[0] + Math.sin(yaw) * Math.cos(pitch) * distance,
    target[1] + Math.sin(pitch) * distance,
    target[2] + Math.cos(yaw) * Math.cos(pitch) * distance,
  ];
  return {
    eye,
    target,
    shift,
    focal: tall ? 1.46 : frame < 120 ? 2.38 : 1.88,
    lightAngle: frame * 0.016,
    ribbonPhase:
      1.13 + 3.55 * ease(270, 444, frame) + 0.18 * ease(570, 701, frame),
    ribbonReveal: frame < 270 ? 0 : Math.ceil(192 * ease(270, 406, frame)),
    titleAlpha: cover ? 1 : ease(596, 638, frame),
  };
}

// Precompute the fixed-step bounce once. Random access reads a slice of this table.
const count = 216;
const start = 456;
const ticks = 280;
const states = Array.from({ length: count }, (_, id) => {
  const gen = (channel: string) =>
    frameRandom(0, "fragment-" + id + "-" + channel);
  const angle = gen("angle") * tau;
  return {
    delay: Math.floor(gen("delay") * 27),
    x: Math.cos(angle) * 1.56,
    y: -0.7 + Math.sin(angle) * 0.52,
    z: 0.48 + gen("z") * 0.37,
    vx: Math.cos(angle) * (1.1 + gen("vx") * 2.75),
    vy: 0.45 + gen("vy") * 2.22,
    vz: (gen("vz") - 0.55) * 2.15,
  };
});
const table: Float32Array[] = [];
for (let tick = 0; tick < ticks; tick++) {
  const out: number[] = [];
  for (const p of states) {
    if (tick < p.delay) continue;
    if (tick > p.delay) {
      const dt = 1 / 120;
      p.vy -= 6.2 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < -2.14) {
        p.y = -2.14 + (-2.14 - p.y) * 0.55;
        p.vy = Math.abs(p.vy) * 0.55;
        p.vx *= 0.8;
        p.vz *= 0.8;
      }
    }
    out.push(p.x, p.y, p.z, 0, 1, 0);
  }
  table.push(new Float32Array(out));
}
export function fragments(frame: number) {
  return table[(frame - start) * 4];
}
