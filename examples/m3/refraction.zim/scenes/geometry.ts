export type Vec = readonly [number, number, number];
type Profile = readonly (readonly [number, number])[];
export const tau = Math.PI * 2;

export function unit(v: Vec): Vec {
  const l = Math.hypot(...v);
  return l ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 1];
}
export function cross(a: Vec, b: Vec): Vec {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
export function subtract(a: Vec, b: Vec): Vec {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function add(a: Vec, b: Vec): Vec {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function times(p: Vec, factor: number): Vec {
  return [p[0] * factor, p[1] * factor, p[2] * factor];
}

function grid(
  a: number,
  b: number,
  evaluate: (i: number, j: number) => [Vec, Vec],
) {
  const vertices: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= a; i++) {
    for (let j = 0; j <= b; j++) {
      const [point, normal] = evaluate(i, j);
      vertices.push(...point, ...normal);
      if (i < a && j < b) {
        const k = i * (b + 1) + j;
        indices.push(k, k + 1, k + b + 1, k + 1, k + b + 2, k + b + 1);
      }
    }
  }
  return {
    vertices: new Float32Array(vertices),
    indices: new Uint16Array(indices),
  };
}
export type MeshData = ReturnType<typeof grid>;

export function revolve(profile: Profile, sides = 192, teeth = 0) {
  return grid(profile.length - 1, sides, (i, j) => {
    const [r, z] = profile[i]!;
    const before = profile[Math.max(0, i - 1)]!,
      after = profile[Math.min(i + 1, profile.length - 1)]!;
    const angle = (j / sides) * tau,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const cut = teeth && r > 1.55 ? 0.011 : 0;
    const radius = r + cut * (0.5 + 0.5 * Math.cos(angle * teeth));
    const slope =
      (cut * -0.5 * teeth * Math.sin(angle * teeth)) / Math.max(r, 0.0001);
    return [
      [radius * c, radius * s, z],
      unit([
        (before[1] - after[1]) * (c + slope * s),
        (before[1] - after[1]) * (s - slope * c),
        after[0] - before[0],
      ]),
    ];
  });
}

export function trim(center: number, z: number, radius: number) {
  const profile = Array.from({ length: 13 }, (_, i) => {
    const a = (i * tau) / 12;
    return [center + Math.sin(a) * radius, z + Math.cos(a) * radius] as const;
  });
  return revolve(profile, 192);
}

export function blade(index: number) {
  const count = 11;
  const rotation = (index * tau) / count;
  return grid(20, 10, (i, j) => {
    const t = i / 20;
    const across = j / 10 - 0.5;
    const radius = 0.37 + t * 0.74,
      angle =
        rotation + 0.83 * (1 - t) * (1 - t) + across * (0.28 + (1 - t) * 0.42);
    return [
      [
        radius * Math.cos(angle),
        radius * Math.sin(angle),
        0.125 + index * 0.0015 + t * 0.043 + 0.035 * Math.cos(across * Math.PI),
      ],
      unit([
        -Math.sin(angle) * across * 0.41,
        Math.cos(angle) * across * 0.41,
        1,
      ]),
    ];
  });
}

export const ribbonSegments = 192;
export function ribbon(phase: number) {
  const center = (t: number): Vec => {
    const angle = t * tau * 1.27 + phase;
    const radius =
      1.94 +
      0.27 * Math.sin(t * tau * 0.83) +
      0.22 * Math.pow(Math.abs(t - 0.48) * 2, 4);
    return [
      radius * Math.cos(angle),
      radius * Math.sin(angle) * 0.86,
      0.52 - 1.38 * Math.cos(t * Math.PI) + 0.12 * Math.sin(angle * 2),
    ];
  };
  return grid(ribbonSegments, 8, (i, j) => {
    const t = i / ribbonSegments;
    const p = center(t);
    const tangent = unit(subtract(center(t + 0.001), center(t - 0.001)));
    const across = unit(cross(tangent, [0, 0, 1]));
    const radial = unit(cross(tangent, across));
    const angle = (j / 8) * tau;
    const s = Math.sin(t * Math.PI);
    const width = 0.055 + 0.16 * s;
    const c = Math.cos(angle),
      k = Math.sin(angle);
    const normal = unit(add(times(across, c * 0.24), times(radial, k)));
    return [
      add(p, add(times(across, c * width), times(radial, k * 0.023))),
      normal,
    ];
  });
}

export function ground(): MeshData {
  return {
    vertices: new Float32Array([
      -22, -2.17, -22, 0, 1, 0, 22, -2.17, -22, 0, 1, 0, 22, -2.17, 22, 0, 1, 0,
      -22, -2.17, 22, 0, 1, 0,
    ]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
}
