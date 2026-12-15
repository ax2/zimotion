// A single, continuously articulated fish. Drawn in the project's accent layer.
// The spine trails the head along its trajectory. No cached simulation state.
import {
  disc,
  halo,
  pi,
  smooth,
} from "../../packages/application/templates/art/stage.js";
import type {
  Moment,
  Studio,
} from "../../packages/application/templates/art/stage.js";

type XY = readonly [number, number];

export function leap(
  { w, h, air: c, random }: Studio,
  { beat, seconds }: Moment,
) {
  if (beat <= 1 || beat >= 2) return;
  const s = Math.min(w, h);
  const tall = h > w * 1.2;
  const t = (beat - 1 - 0.143) / 0.61;
  const opacity = smooth(-0.035, 0.1, t) * smooth(1.35, 1.075, t);
  if (t < -0.04 || t > 1.4) return;
  const glint = 0.64 + 0.36 * Math.cos(9 * t);
  const width = tall ? 0.715 : 0.523;
  const jump = tall ? 0.353 : 0.404;
  const water = tall ? 0.664 : 0.627;
  const origin = tall ? 0.183 : 0.366;
  const head: XY = [
    w * (origin + width * t),
    h * (water - 4 * jump * t * (1 - t)),
  ];
  // Integrate a tangent field at equal distances from the head. This preserves
  // length through the apex where a time-lagged tail would collapse into the head.
  const density = 56;
  const length = s * (tall ? 0.397 : 0.362);
  const chain: XY[] = [head];
  function angle(u: number) {
    const age = t - Math.min(u, 1.93) * (tall ? 0.155 : 0.226);
    const bend =
      Math.sin(seconds * 6.25 - u * 4.05) *
      (0.019 + 0.275 * Math.min(u * u, 1.25));
    return Math.atan2(4 * h * jump * (2 * age - 1), w * width) + bend;
  }
  for (let i = 0; i < density * 3; i++) {
    const a = angle((i + 0.5) / density),
      p = chain[i]!;
    chain.push([
      p[0] - (Math.cos(a) * length) / density,
      p[1] - (Math.sin(a) * length) / density,
    ]);
  }
  function point(u: number, d = 0): XY {
    const i = Math.floor(u * density),
      tail = chain[i]!,
      a = angle(u);
    const ds = (u - i / density) * length;
    return [
      tail[0] - ds * Math.cos(a) + s * d * Math.sin(a),
      tail[1] - ds * Math.sin(a) - s * d * Math.cos(a),
    ];
  }
  const rawWidth = (u: number) =>
    Math.pow(Math.max(0, Math.sin(pi * Math.pow(u, 0.68))), 0.55) *
      (0.082 - 0.049 * u) +
    0.012 * u;
  const side = (u: number, v: number) => point(u, v * rawWidth(u));
  function line(width: number, color: string) {
    c.lineWidth = width * s;
    c.strokeStyle = color;
    c.stroke();
  }
  function curve(points: readonly XY[], width: number, color: string) {
    c.beginPath();
    for (const p of points) c.lineTo(...p);
    line(width, color);
  }
  function section(a: number, b: number, fn: (u: number) => XY, n = 48) {
    return Array.from({ length: n + 1 }, (_, i) => fn(a + ((b - a) * i) / n));
  }

  c.save();
  c.lineJoin = c.lineCap = "round";
  const black = "#421829",
    gold = "#ffc457",
    ivory = "#ffefbd",
    ruby = "#ad2418";
  // Ground the take-off and landing in the wave with two timed sprays.
  for (const where of [0, 1]) {
    const age = t - where;
    if (age < -0.06 || age > 0.52) continue;
    for (let i = 0; i < 235; i++) {
      const id = 5000 + where * 1200 + i * 5;
      const flight = age + 0.047 - random(id) * 0.122;
      if (flight < 0) continue;
      const x =
        w * (origin + width * where) + s * (random(id + 1) - 0.45) * flight * 2;
      const y =
        h * water +
        s * (flight * flight * 3.55 - flight * (0.52 + random(id + 2) * 1.52));
      c.globalAlpha = smooth(0, 0.025, flight) * smooth(0.46, 0.18, flight);
      disc(
        c,
        x,
        y,
        s * (0.0008 + 0.005 * random(id + 3) ** 2),
        i % 3 ? ivory : gold,
      );
    }
  }
  if (opacity <= 0) {
    c.restore();
    return;
  }
  c.globalAlpha = opacity;
  // Mask the part of the fish that is still below the wave.
  c.beginPath();
  c.moveTo(-1, -1);
  c.lineTo(w + 1, -1);
  for (let i = 200; i >= 0; i--) {
    const x = (w * i) / 200;
    c.lineTo(
      x,
      h * water +
        s *
          (0.018 * Math.sin((x / s) * 19 + seconds * 2) +
            0.009 * Math.sin((x / s) * 55 - seconds)),
    );
  }
  c.closePath();
  c.clip();
  // Long amber streamers, each centred on a different earlier pose.
  for (let i = 0; i < 18; i++) {
    const d = random(22 + i) - 0.5;
    const f = section(0.76, 1.93 + random(i) * 0.63, (u) =>
      point(
        u,
        d * (0.04 + 0.24 * Math.sin(2.1 * u + seconds)) +
          0.064 * Math.sin(u * 3 + seconds * 4),
      ),
    );
    c.globalAlpha = opacity * (0.28 + 0.6 * random(145 + i));
    curve(f, 0.00062 + 0.0016 * random(78 + i), i % 3 ? gold : ivory);
  }
  c.globalAlpha = opacity;
  const [cx, cy] = point(0.34);
  halo(c, cx, cy, s * 0.31, "#ffbc4944");

  // Separate curved fin rays move under the same path as the scales.
  function fin(
    a: number,
    b: number,
    d: number,
    height: number,
    count: number,
    root: number,
  ) {
    const ray = (u: number, k: number) => {
      if (a > 0.9) {
        const distance = (b - a) * (0.43 + 0.57 * (1 - k));
        return point(
          a + distance * u,
          height *
            ((1 - k) * (0.07 + 0.69 * u) +
              (0.29 + 0.32 * k) * Math.sin(pi * u) * (1 - 0.51 * k)) +
            0.012 * u * Math.sin(seconds * 7.3 + a),
        );
      }
      const length = (b - a) * (0.51 + 0.49 * k);
      const vel = Math.sin(9 * seconds - 4 * a) * 0.023;
      return point(
        a + length * u,
        d +
          height * (u * (1 - 0.82 * k) + Math.sin(u * pi) * (0.3 + 0.17 * k)) +
          (root * rawWidth(a) + vel * u * u) * (1 - u * 0.71),
      );
    };
    const rim = [
      ...section(0, 1, (u) => ray(u, 0)),
      ...section(0, 1, (k) => ray(1, k)),
      ...section(1, 0, (u) => ray(u, 1)),
    ];
    c.beginPath();
    for (const p of rim) c.lineTo(...p);
    c.closePath();
    c.fillStyle = "#d43914dd";
    c.fill();
    line(0.0026, black);
    for (let i = 0; i < count; i++) {
      const k = (i + 0.5) / count;
      curve(
        section(0, 1, (u) => ray(u, k), 22),
        i % 4 ? 0.00082 : 0.00166,
        i % 4 ? gold : ivory,
      );
    }
    curve(rim, 0.00106, gold);
  }
  fin(0.926, 1.59, 0, 0.136, 25, 0);
  fin(0.934, 1.47, 0, -0.12, 25, 0);
  fin(0.28, 0.81, 0, 0.069, 24, 0.68);
  fin(0.55, 0.8, 0, -0.085, 13, -0.58);

  const rim = [
    ...section(0, 1, (u) => side(u, 1)),
    ...section(1, 0, (u) => side(u, -1)),
  ];
  c.beginPath();
  for (const p of rim) c.lineTo(...p);
  c.closePath();
  const tone = c.createLinearGradient(
    ...point(0.44, 0.075),
    ...point(0.44, -0.075),
  );
  tone.addColorStop(0, "#6b151d");
  tone.addColorStop(0.2, "#da3611");
  tone.addColorStop(0.42, "#ff841a");
  tone.addColorStop(0.74, "#ffbf46");
  tone.addColorStop(1, ivory);
  c.fillStyle = tone;
  c.fill();
  line(0.006, black);
  line(0.0026, gold);
  c.save();
  c.clip();
  for (let row = -5; row <= 5; row++) {
    const y = row * 0.16;
    for (let i = 20; i >= 0; i--) {
      const x = 0.23 + 0.032 * (i + 0.5 * (row & 1));
      const light = Math.cos(7.9 * x + 8.5 * seconds + row * 0.24);
      const arc = section(
        -1,
        1,
        (j) => side(x + 0.015 - 0.031 * j * j, y + 0.124 * j),
        9,
      );
      c.beginPath();
      for (const p of arc) c.lineTo(...p);
      c.fillStyle = light > 0.84 ? "#fff4a58a" : "#b52f133a";
      c.fill();
      line(0.00146, light > 0.28 ? ivory : row > 1 ? gold : ruby);
    }
  }
  for (let i = 0; i < 6; i++)
    curve(
      section(0.018, 0.99, (u) => side(u, 0.76 + 0.048 * i)),
      0.0012,
      i % 2 ? gold : ruby,
    );
  for (const x of [0.178, 0.194, 0.209])
    curve(
      section(-1, 1, (v) => side(x - 0.064 * v * v, v)),
      0.0021,
      x === 0.194 ? ivory : ruby,
    );
  c.restore();
  fin(0.182, 0.52, 0, -0.092, 19, -0.29);

  // Gilt brow, dark pupil, tiny catchlight and the two barbels of a carp.
  const [ex, ey] = side(0.086, 0.32);
  disc(c, ex, ey, s * 0.012, black);
  disc(c, ex, ey, s * 0.0095, gold);
  disc(c, ex, ey, s * 0.0062, black);
  disc(c, ex + s * 0.002, ey - s * 0.003, s * 0.0031, ivory);
  curve(
    section(0.006, 0.052, (u) => side(u, -0.41 - 0.21 * Math.sin(u * 27))),
    0.0026,
    black,
  );
  for (let i = 0; i < 2; i++) {
    const p = section(0, 1, (u) =>
      point(
        0.012 - 0.07 * u + 0.29 * u * u,
        -0.024 -
          (0.05 + i * 0.015) * Math.sin(u * 2.06) +
          0.012 * Math.sin(7 * u + seconds),
      ),
    );
    curve(p, 0.0031, ruby);
    curve(p, 0.0015, ivory);
  }
  for (let i = 0; i < 235; i++) {
    const age = random(404 + i);
    const p = point(
      0.63 + 1.69 * age,
      (random(921 + i) - 0.5) * (0.09 + 0.4 * age),
    );
    const radius = s * (0.00074 + 0.0035 * random(i + 83) ** 2);
    c.globalAlpha =
      opacity * (1 - age) * (0.51 + 0.49 * Math.sin(i + seconds * 4));
    if (i % 9 === 0) halo(c, ...p, radius * 5, "#ff793988");
    disc(c, ...p, radius, i % 2 ? ivory : gold);
  }
  c.globalAlpha = opacity * glint;
  halo(c, ...side(0.36, 0.3), s * 0.065, "#fff7b6b0");
  c.restore();
}
