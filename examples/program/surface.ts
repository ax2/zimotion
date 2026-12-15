import { defineCanvas } from "/@zimotion/v1/canvas.js";
import { sweep, sphere } from "/@zimotion/v1/geometry.js";
import { createStage } from "/@zimotion/v1/stage.js";
import {
  perspectiveCamera,
  particleField,
  springTrack,
} from "/@zimotion/v1/dynamics.js";
import { applyLight } from "/@zimotion/v1/light.js";
import { colorRamp } from "/@zimotion/v1/color.js";

// A client of the engine. No project-specific drawing lives in the SDK.
const stage = createStage({ width: innerWidth, height: innerHeight });
const tau = 2 * Math.PI;
const orbit = sweep({
  closed: true,
  segments: 280,
  sides: 24,
  twist: tau,
  aspect: 0.25,
  radius: (t) => 0.19 + 0.08 * Math.cos(6 * tau * t),
  path(t) {
    const a = t * tau;
    const r = 1.05 + 0.43 * Math.cos(3 * a);
    return [r * Math.cos(2 * a), r * Math.sin(2 * a), 0.65 * Math.sin(3 * a)];
  },
});
const bead = sphere(0.47);
const tilt = springTrack(
  [
    { frame: 0, value: 0.45 },
    { frame: 16, value: -0.45 },
  ],
  { frequency: 1.15, dampingRatio: 0.54 },
);
const hue = colorRamp(["#ffda90", "#ff631c", "#5191ff"], { space: "oklch" });
const field = particleField({
  count: 640,
  seed: "points",
  spawn(i, r) {
    const a = r("angle") * tau,
      s = 1 + r("speed") * 2.2;
    return {
      lifeFrames: 108,
      position: [s * Math.cos(a), s * Math.sin(a), r("z") * 4 - 2],
      velocity: [0.09, -0.03, 0.25],
      acceleration: [0, -0.02],
      drag: 0.42,
    };
  },
});

export default defineCanvas((c, f) => {
  const { view, timeSeconds: t, inputs } = f;
  const power = f.audio?.rms ?? 0;
  const camera = {
    width: view.width,
    height: view.height,
    eye: [0.7, 0.5, 5.6] as const,
    fov:
      (360 / Math.PI) *
      Math.atan(
        Math.tan((19 * Math.PI) / 180) * Math.max(1, view.height / view.width),
      ),
  };
  const focus = perspectiveCamera(camera);
  const gradient = c.createRadialGradient(
    view.cx,
    view.cy,
    0,
    view.cx,
    view.cy,
    view.short,
  );
  gradient.addColorStop(0, "#321848");
  gradient.addColorStop(0.6, "#0b0c21");
  gradient.addColorStop(1, "#030610");
  c.fillStyle = gradient;
  c.fillRect(0, 0, view.width, view.height);
  const points = field.sample(f);
  const dust = (front: boolean) => {
    c.save();
    c.globalCompositeOperation = "lighter";
    for (const p of points) {
      const at = focus(p.position);
      if (!at || at.depth < 5.6 !== front) continue;
      c.fillStyle = hue((p.index % 19) / 18);
      c.globalAlpha = 0.16 + 0.15 * (p.index % 6);
      c.beginPath();
      c.arc(at.x, at.y, at.scale * (0.0017 + (p.index % 7) * 0.0009), 0, tau);
      c.fill();
    }
    c.restore();
  };
  dust(false);
  c.drawImage(
    stage.render({
      camera,
      shadow: inputs?.shadow === false ? false : { radius: 2.4, softness: 1.6 },
      reflectors:
        inputs?.cards === false
          ? []
          : [
              {
                direction: [-0.75, 0.5, 1],
                size: [0.85, 0.066],
                rotation: 0.82,
                color: "#fff9d8",
                intensity: 10,
              },
              {
                direction: [0.65, 0.3, 0.6],
                size: [0.048, 0.77],
                rotation: -0.42,
                color: "#8ef7ff",
                intensity: 9,
              },
              {
                direction: [0, -0.68, -0.9],
                size: [1.65, 0.16],
                rotation: 0.3,
                color: "#fe804e",
                intensity: 6,
              },
              {
                direction: [0.1, 1, -0.34],
                size: [1.16, 0.18],
                color: "#aea6ff",
                intensity: 4,
              },
            ],
      objects: [
        {
          geometry: orbit,
          rotation: [tilt(f).value, 0.3 + t * 0.7, -0.22 + t * 0.18],
          material: {
            color: "#efaf6d",
            metalness: 0.79,
            roughness: Number(inputs?.roughness ?? 0.25),
            iridescence: 0.84,
          },
        },
        {
          geometry: bead,
          material: {
            color: "#4d47b8",
            metalness: 0.52,
            roughness: 0.2,
            iridescence: 0.7,
          },
        },
      ],
      sky: "#a6c8ff",
      ground: "#2e1730",
      lights: [
        {
          direction: [-0.65, 1, 1],
          color: "#fff2d0",
          intensity: 3 + power * 18,
          spread: 0.3,
        },
        {
          direction: [1, 0.25, -0.5],
          color: "#826dff",
          intensity: 4,
          spread: 0.22,
        },
        {
          direction: [-0.3, -1, 0.3],
          color: "#ff5116",
          intensity: 2,
          spread: 0.31,
        },
        {
          direction: [1, 1, 0.7],
          color: "#9eefff",
          intensity: 0.84,
          spread: 0.25,
        },
      ],
    }),
    0,
    0,
  );
  dust(true);
  if (inputs?.post !== false)
    applyLight(c, {
      bloom: 1.35,
      threshold: 0.52,
      levels: 7,
      saturation: 1.15,
      grain: 0.016,
      vignette: 0.3,
    });
});
