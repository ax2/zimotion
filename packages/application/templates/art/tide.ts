// Optional editable subject for the artwork starter.
import { disc, halo, pi, smooth, tau } from "./stage.js";
import type { Brush, Painter } from "./stage.js";

const pigments = {
  amber: {
    sky: "#ead3a9",
    paper: "#fff3d7",
    mist: "#f5bd78",
    sun: ["#c33121", "#f5682f", "#ffba4d"],
    ridge: "#445855",
    deep: "#042433",
    base: "#043d4a",
    sea: "#086673",
    foam: "#65bfae",
    foil: "#ffc16a",
  },
  jade: {
    sky: "#bbd6bc",
    paper: "#f7f0cc",
    mist: "#deb971",
    sun: ["#a53429", "#ee7739", "#ffdb83"],
    ridge: "#45644f",
    deep: "#032827",
    base: "#06473f",
    sea: "#157464",
    foam: "#8fc79b",
    foil: "#efd28b",
  },
  ultraviolet: {
    sky: "#d8bfbd",
    paper: "#fff0df",
    mist: "#ec8a7b",
    sun: ["#971f45", "#ed4d40", "#fec764"],
    ridge: "#5e506a",
    deep: "#181c3d",
    base: "#2c355d",
    sea: "#425886",
    foam: "#88a7ca",
    foil: "#ffcd90",
  },
} as const;
type Ink = (typeof pigments)[keyof typeof pigments];
type Dice = (i: number) => number;
function stroke(c: Brush, width: number, color: string | CanvasGradient) {
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}
function gull(
  c: Brush,
  x: number,
  y: number,
  size: number,
  a: number,
  phase: number,
  ink: string,
) {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.rotate(a);
  const lift = Math.cos(phase) * 0.42 - 0.35;
  c.beginPath();
  c.moveTo(-1, lift);
  c.quadraticCurveTo(-0.37, lift - 0.17, 0, -0.057);
  c.quadraticCurveTo(0.32, lift - 0.15, 0.94, lift * 0.82);
  c.quadraticCurveTo(0.19, lift + 0.1, 0.054, 0.1);
  c.lineTo(-0.08, 0.24);
  c.lineTo(-0.085, 0.09);
  c.quadraticCurveTo(-0.36, lift + 0.06, -1, lift);
  c.fillStyle = ink;
  c.fill();
  c.restore();
}

// Trace a crest, the inner hollow, and the return flow of a breaking wave.
// All strokes share its local coordinates and move with the water.
function breaker(
  c: Brush,
  x: number,
  y: number,
  scale: number,
  flip: number,
  phase: number,
  force: number,
  ink: Ink,
  rnd: Dice,
) {
  c.save();
  c.translate(x, y);
  c.scale(flip * scale, scale);
  c.lineCap = "round";
  c.lineJoin = "round";
  const roll = phase * 0.59;
  const reach = 0.09 * Math.sin(roll) + 0.28 * force;
  const crestY = -1 - 0.046 * Math.sin(roll + 0.45);
  const lip = 0.65 + reach;
  const curl = -0.36 + 0.08 * Math.cos(roll) + 0.19 * force;
  const shape = new Path2D();
  shape.moveTo(-4, 1.21);
  shape.bezierCurveTo(-1.33, 1.08, -1.66, crestY + 0.08, -0.29, crestY);
  shape.bezierCurveTo(
    0.13,
    crestY - 0.03,
    lip - 0.06,
    crestY + 0.06,
    lip,
    curl,
  );
  shape.bezierCurveTo(lip - 0.25, curl - 0.25, -0.16, -0.67, -0.17, -0.09);
  shape.bezierCurveTo(-0.16, 0.92, 1.36, 0.98, 3.66, 0.8);
  shape.lineTo(4, 5);
  shape.lineTo(-4, 5);
  shape.closePath();
  const ocean = c.createLinearGradient(-0.25, -1.05, -0.68, 0.91);
  ocean.addColorStop(0, ink.foam);
  ocean.addColorStop(0.19, ink.sea);
  ocean.addColorStop(0.51, ink.base);
  ocean.addColorStop(0.87, ink.deep);
  ocean.addColorStop(1, ink.base);
  c.fillStyle = ocean;
  c.fill(shape);
  c.save();
  c.clip(shape);
  // Each family of incisions follows a different streamline. The lift contracts at the lip.
  for (let i = 0; i < 126; i++) {
    const u = (i + 0.37) / 126,
      d = Math.sin(phase * 0.73 + u * 21) * 0.019;
    const waviness = 0.019 * Math.sin(u * 40 + roll);
    const top = crestY - 0.13 + 0.89 * u + d;
    const tailX = -4.12 + 4.79 * u;
    const k = 0.009 * Math.sin(47 * u + phase);
    c.beginPath();
    c.moveTo(tailX, 1.65);
    c.bezierCurveTo(
      -0.86 - 1.98 * (1 - u),
      1.06 + d,
      -1.61 + 1.26 * u,
      top + 0.18,
      -0.35 + 0.11 * u,
      top,
    );
    c.bezierCurveTo(
      0.085 - 0.1 * u,
      top - 0.076,
      lip - 0.18 - 0.41 * u,
      top + 0.12,
      lip - 0.04 - 0.29 * u,
      curl + 0.05 + u * 0.44,
    );
    const heat = Math.pow(Math.max(0, Math.cos(20 * u - roll)), 14);
    const gold = i % 12 === 0 || i % 12 === 2;
    const line = gold
      ? ink.foil
      : i % 4 === 1
        ? ink.deep
        : i % 3
          ? ink.foam
          : ink.paper;
    c.globalAlpha = gold ? 0.93 : 0.23 + 0.41 * heat + 0.11 * rnd(i);
    stroke(
      c,
      gold
        ? 0.006
        : 0.002 +
            k * 0.08 +
            (i % 4 === 1 ? 0.019 : 0.004) * (0.3 + rnd(i + 190)),
      line,
    );
    // Interrupted bright marks on the upper shoulder.
    const shift = (u * 1.24 + phase * 0.08) % 1;
    c.beginPath();
    c.moveTo(-1.61 + u * 0.79, -0.11 + 0.37 * u + waviness);
    c.quadraticCurveTo(
      -1.3 + u * 0.88,
      top + 0.38 + d,
      -1.03 + u * 0.69,
      top + 0.29 + waviness,
    );
    stroke(c, 0.0025 + shift * 0.004, ink.paper);
  }
  for (let j = 0; j < 65; j++) {
    const u = j / 65;
    c.beginPath();
    c.moveTo(0.28 + u * 0.41, -0.57 + u * 0.07);
    c.bezierCurveTo(
      -0.16 - u * 0.63,
      -0.76,
      -0.6 - u * 0.33,
      0.32,
      0.51 - u * 0.48,
      0.681 + u * 0.5,
    );
    c.bezierCurveTo(1.45, 1.02 + u * 0.25, 2.61, 0.72 + u * 0.41, 4, 0.71 + u);
    c.globalAlpha = j % 6 === 0 ? 0.68 : 0.36;
    stroke(
      c,
      0.0025 + rnd(j + 587) * 0.007,
      j % 6 === 0 ? ink.foil : j % 3 ? ink.sea : ink.foam,
    );
  }
  c.restore();
  // Rim spray follows the outer shoulder, then breaks free in small curls.
  const point = (t: number) => {
    const u = 1 - t;
    return [
      -0.29 * u * u * u +
        0.13 * 3 * u * u * t +
        (lip - 0.06) * 3 * u * t * t +
        lip * t * t * t,
      crestY * u * u * u +
        (crestY - 0.03) * 3 * u * u * t +
        (crestY + 0.06) * 3 * u * t * t +
        curl * t * t * t,
    ] as const;
  };
  c.strokeStyle = ink.foil;
  c.lineWidth = 0.012;
  c.stroke(shape);
  for (let i = 0; i < 90; i++) {
    const q = i / 90,
      [bx, by] = point(q);
    const swell = 0.54 + 0.38 * Math.sin(24 * q + roll) + 0.26 * rnd(i + 3800);
    const l = (0.12 + rnd(i + 440) * 0.35) * swell * (1 + 0.83 * force);
    const angle = -1.09 + q * 1.65 + 0.24 * Math.sin(q * 12 + phase * 0.5);
    const dx = Math.cos(angle) * l,
      dy = Math.sin(angle) * l;
    const hook = 0.02 + l * 0.52;
    const tipX = bx + dx + 0.065,
      tipY = by + dy + hook * 0.59;
    const curve = () => {
      c.beginPath();
      c.moveTo(bx - 0.039, by + 0.032);
      c.bezierCurveTo(
        bx + dx * 0.18,
        by + dy * 0.63,
        bx + dx * 0.73 + 0.071,
        by + dy - 0.03,
        tipX,
        tipY,
      );
    };
    curve();
    stroke(c, 0.006 + 0.026 * rnd(i + 366), i % 4 ? ink.paper : ink.foil);
    if (i % 3 === 0) {
      curve();
      stroke(c, 0.0035, ink.sea);
      disc(c, tipX, tipY, 0.009 + l * 0.034, ink.paper);
    }
    if (i % 2 === 0) {
      const len = 0.048 + hook * 0.26;
      c.beginPath();
      c.moveTo(bx + dx * 0.32, by + dy * 0.5);
      c.quadraticCurveTo(
        bx + dx * 0.81,
        by + dy - len * 1.4,
        bx + dx * 0.94,
        by + dy - len,
      );
      stroke(c, 0.006, ink.foil);
    }
  }
  // Ballistic flecks with steady emission. A whole trajectory fades before wrapping.
  for (let i = 0; i < 1190; i++) {
    const id = i * 7 + 7300;
    const age = (rnd(id) + phase * (0.14 + rnd(id + 1) * 0.14)) % 1;
    const [px, py] = point(rnd(id + 2));
    const flight = 0.09 + Math.pow(rnd(id + 3), 2.4) * (0.7 + 0.52 * force);
    const dx = (rnd(id + 4) * 1.5 - 0.6) * flight;
    const a = age * 1.52;
    c.globalAlpha = smooth(0, 0.08, age) * smooth(1, 0.64, age);
    disc(
      c,
      px + dx * a,
      py + flight * (a * a * 0.85 - 1.58 * a),
      0.0016 + Math.pow(rnd(id + 5), 4) * 0.012,
      i % 4 ? ink.paper : ink.foil,
    );
  }
  c.restore();
}

export const paint: Painter = ({ w, h, ground: c, air, random, content }) => {
  const vertical = w / h <= 1.2,
    tall = h > w * 1.2;
  const s = Math.min(w, h);
  const ink = pigments[content.palette];
  const salt = random(44) * tau;
  return ({ beat, seconds: time, camera, label, verticalType }) => {
    const macro = (1 - smooth(0.06, 0.94, beat)) * (1 - label);
    const readAbove = label * (vertical && !verticalType ? 1 : 0);
    const crash = beat - 1.4;
    const pulse = camera.energy * Math.exp(-Math.pow((beat - 1.4) / 0.157, 2));
    const phase = time + salt;
    const horizon = h * (vertical ? (tall ? 0.677 : 0.667) : 0.68);
    const offset = 1 - smooth(0.02, 1.17, beat);
    const impact =
      crash > 0
        ? Math.sin(crash * 61) * Math.exp(-crash * 10) * camera.energy
        : 0;
    const sunX =
      w * (vertical ? 0.329 : 0.345) + s * (0.041 * offset + 0.27 * macro);
    const sunY =
      h * (vertical ? (tall ? 0.369 : 0.357) : 0.336) +
      s * (0.105 * offset + 0.18 * macro + readAbove * (tall ? 0.06 : 0.14));
    const radius = s * (vertical ? 0.213 : 0.203) * (1 + 0.64 * macro);
    const sky = c.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, ink.sky);
    sky.addColorStop(0.43, ink.paper);
    sky.addColorStop(1, ink.mist);
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h);
    halo(c, sunX, sunY, radius * 1.8, "#ff9a3466");
    c.globalAlpha = Math.min(1, 0.83 * camera.light);
    halo(c, sunX, sunY, radius * 1.43, "#fff4b5b8");
    c.globalAlpha = 1;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.arc(sunX, sunY, radius * [1.045, 1.08, 1.31, 1.49][i]!, 0, tau);
      stroke(
        c,
        s * (i === 0 ? 0.0022 : 0.0009),
        i < 2 ? "#b58b45bd" : "#b58b457d",
      );
    }
    const sun = c.createLinearGradient(
      sunX,
      sunY - radius,
      sunX,
      sunY + radius,
    );
    sun.addColorStop(0, ink.sun[0]);
    sun.addColorStop(0.57, ink.sun[1]);
    sun.addColorStop(1, ink.sun[2]);
    disc(c, sunX, sunY, radius, sun);
    // Tonal, interrupted bands through the sun. No artwork is loaded from disk.
    for (let i = 0; i < 220; i++) {
      const z = random(i + 378) * 1.88 - 0.91;
      const v = radius * Math.sqrt(1 - z * z);
      const u = random(i + 629) * 2 - 1;
      c.fillStyle = i % 2 ? "#fcedae38" : "#86231320";
      c.fillRect(
        sunX + v * u,
        sunY + radius * z,
        v * Math.min(1 - u, 0.012 + random(i) * 0.23),
        s * (0.00059 + random(i + 21) * 0.0017),
      );
    }
    // Veils of fine cloud pass the horizon more slowly than the print in the foreground.
    for (let i = 0; i < 26; i++) {
      const x = sunX + s * (random(1620 + i) * 1.66 - 0.85 - 0.023 * time);
      const y = sunY + s * (0.39 * random(1990 + i) - 0.084);
      const l = s * (0.03 + 0.33 * random(i + 710));
      c.globalAlpha = 0.17 + 0.38 * random(i + 995);
      c.beginPath();
      c.moveTo(x - l * 0.5, y);
      c.lineTo(x + l, y - s * 0.004);
      c.lineTo(x, y + s * (0.001 + (i % 4) * 0.003));
      c.fillStyle = ink.paper;
      c.fill();
    }
    c.globalAlpha = 1;
    for (let j = 0; j < 5; j++) {
      c.beginPath();
      c.moveTo(-1, h);
      for (let i = 0; i <= 440; i++) {
        const u = i / 440,
          x = u * w;
        const a = (x / s) * 7.4 + j * 4.3 + time * 0.023 * (j + 1) + salt;
        const mountain = Math.abs(
          Math.sin(0.86 * a) +
            0.22 * Math.cos(2.9 * a) +
            0.14 * Math.sin(6.4 * a) +
            0.05 * Math.cos(19.2 * a),
        );
        const peak =
          0.27 + 0.73 * Math.pow(Math.abs(Math.cos((u - 0.44) * pi)), 4);
        const y =
          horizon -
          s *
            (0.103 -
              j * 0.032 +
              mountain * 0.084 * peak +
              0.017 * random(i + j * 440));
        c.lineTo(x, y);
      }
      c.lineTo(w + 1, h);
      c.closePath();
      c.fillStyle = ink.ridge;
      c.globalAlpha = 0.11 + j * 0.08;
      c.fill();
      stroke(c, s * 0.0016, ink.foil);
    }
    c.globalAlpha = 1;
    // A small flock establishes scale. Each bird has an independently timed wing beat.
    for (let i = 0; i < 7; i++) {
      const x =
        sunX + s * (0.16 - time * 0.022 + i * 0.038 + 0.052 * random(i + 355));
      const y =
        sunY +
        s *
          (-0.065 - 0.09 * random(i + 377) + 0.026 * Math.sin(i + time * 0.53));
      gull(
        c,
        x,
        y,
        s * (0.008 + 0.014 * random(i + 49)),
        0.14 * Math.sin(i + time),
        i + time * 4.35,
        ink.deep,
      );
    }
    c.fillStyle = ink.deep;
    c.fillRect(0, horizon, w, h - horizon);
    // Swells, with separate phase velocities and altitude-dependent line spacing.
    function swell(j: number, front: boolean) {
      const speed = phase * (0.24 + j * 0.064);
      const y0 =
        horizon +
        s *
          (0.051 * label +
            (front ? 0.101 : -0.096) +
            j * (tall ? 0.078 : 0.055));
      const crest = (x: number) => {
        const p = x / s;
        return (
          y0 +
          s *
            (Math.sin(p * 4.85 + j * 2.25 - speed) * 0.052 +
              Math.sin(p * 8.8 + speed * 0.93 + j) * 0.033 +
              Math.sin(p * 18 - speed * 0.47 + j * 1.19) * 0.009)
        );
      };
      const path = (k: number) => {
        c.beginPath();
        c.moveTo(-1, h + 2);
        for (let i = 0; i <= 216; i++) {
          const x = (w * i) / 216;
          const y =
            crest(x + s * k * 0.025) +
            s * (k * 0.105 + 0.013 * k * Math.sin((x / s) * 19 + speed));
          c.lineTo(x, y);
        }
        c.lineTo(w + 2, h + 2);
      };
      path(0);
      const tone = c.createLinearGradient(0, y0 - s * 0.07, 0, y0 + s * 0.088);
      tone.addColorStop(0, j % 2 ? ink.foam : ink.sea);
      tone.addColorStop(0.41, j % 3 ? ink.sea : ink.base);
      tone.addColorStop(1, ink.deep);
      c.fillStyle = tone;
      c.fill();
      stroke(c, s * 0.0028, ink.foil);
      for (let i = 1; i < 18; i++) {
        path((i / 17) ** 1.48);
        c.globalAlpha = i % 7 === 0 ? 0.91 : 0.45;
        stroke(
          c,
          s * (i % 7 === 0 ? 0.00155 : 0.00086),
          i % 7 === 0 ? ink.foil : i % 2 === 0 ? ink.foam : ink.deep,
        );
      }
      c.globalAlpha = 1;
    }
    for (let j = 0; j < 4; j++) swell(j, false);
    const swellRise = 0.075 * Math.sin(phase * 0.9) + 0.17 * pulse;
    const r =
      s *
      camera.scale *
      (vertical ? (tall ? 0.446 : 0.338) : 0.355) *
      (1 + swellRise + 0.28 * offset + 2.28 * macro - 0.11 * readAbove);
    const x =
      w * (vertical ? 0.302 : 0.208) +
      s *
        (0.12 * offset +
          0.12 * pulse +
          0.031 * Math.sin(phase * 0.69) +
          0.18 * macro +
          0.023 * impact -
          0.07 * readAbove);
    const y =
      horizon -
      s * (vertical ? 0.007 : 0.026) +
      s *
        (0.057 * Math.sin(phase * 0.92) -
          0.046 * pulse +
          0.58 * macro +
          0.019 * impact +
          0.185 * readAbove);
    breaker(c, x, y, r, 1, phase, pulse, ink, random);
    breaker(
      c,
      w * 0.9,
      horizon + s * (tall ? 0.14 : 0.19),
      s * (vertical ? 0.24 : 0.214) * (1 + 0.14 * Math.cos(phase * 0.54)),
      -1,
      phase * 0.87 + 0.9,
      pulse * 0.41,
      ink,
      random,
    );
    for (let j = 1; j <= (tall ? 8 : 5); j++) swell(j, true);
    // The fracture throws a sheet of foam past the lens. Each bead has its own launch time.
    if (crash > -0.06 && crash < 0.67) {
      const origin = w * (vertical ? 0.622 : 0.48);
      for (let i = 0; i < 630; i++) {
        const id = 26000 + 8 * i;
        const age = crash * 2.1 + 0.12 - random(id) * 0.31;
        if (age <= 0 || age >= 1) continue;
        const speed = 0.2 + random(id + 1) * camera.energy;
        const sx = origin + s * (random(id + 2) * 0.36 - 0.13);
        const sy = horizon - s * (0.24 + 0.32 * random(id + 3));
        const vx = (random(id + 4) - 0.31) * 1.39 * speed,
          vy = -0.97 * speed;
        const xx = sx + s * age * vx,
          yy = sy + s * age * (vy + 1.14 * age);
        const grain = s * (0.00063 + 0.011 * Math.pow(random(id + 5), 5));
        air.globalAlpha = smooth(0, 0.08, age) * smooth(1, 0.45, age);
        const fill = i % 4 === 0 ? ink.foil : ink.paper;
        if (i % 5 === 0) {
          air.beginPath();
          air.moveTo(xx, yy);
          air.lineTo(xx - s * 0.035 * vx, yy - s * 0.035 * (vy + 2.28 * age));
          stroke(air, grain, fill);
        } else disc(air, xx, yy, grain, fill);
      }
    }
    // Chipped gold leaf scattered in the troughs.
    for (let i = 0; i < 1060; i++) {
      const id = 40000 + i * 5;
      const dx = random(id),
        depth = random(id + 1),
        size = s * (0.0005 + Math.pow(random(id + 2), 5) * 0.0036);
      const u = (dx + 0.007 * time * (1 + depth)) % 1;
      const base = horizon + s * 0.024 + depth * (h - horizon - s * 0.024);
      const py = base + s * 0.042 * Math.cos(u * 11 + phase + depth * 8);
      air.fillStyle = i % 5 ? ink.foil : ink.paper;
      air.globalAlpha = random(id + 3) * 0.77;
      air.fillRect(w * u, py, size * (0.56 + random(id + 4) * 2.38), size);
    }
    air.globalAlpha = 1;
    const depth = air.createLinearGradient(0, h * 0.76, 0, h);
    depth.addColorStop(0, ink.deep + "00");
    depth.addColorStop(1, ink.deep + "8a");
    air.fillStyle = depth;
    air.fillRect(0, h * 0.76, w, h * 0.24);
    if (label > 0 && !vertical && beat < 2) {
      const mist = air.createLinearGradient(0.424 * w, 0, 0.596 * w, 0);
      mist.addColorStop(0, ink.paper + "00");
      mist.addColorStop(1, ink.paper + "df");
      air.globalAlpha = label;
      air.fillStyle = mist;
      air.fillRect(0, 0, w, h * 0.59);
    }
  };
};
