import type { MeasuredPath } from "./paths.js";
import { assertFrameCount } from "./clock.js";
import {
  along,
  cross,
  dot,
  finite3,
  relative,
  unit,
  type Vector3,
} from "./math3.js";

export interface Geometry {
  /** Interleaved xyz, normal xyz and uv, eight floats per vertex. */
  readonly vertices: Float32Array;
  /** Optional smooth +U (unit xyz) and handedness (±1), or four zeros at
   * a singularity. Omit or recompute when changing position, normals or UVs. */
  readonly tangents?: Float32Array;
  readonly indices: Uint32Array;
}
export interface SurfaceOptions {
  readonly point: (u: number, v: number) => Vector3;
  readonly normal?: (u: number, v: number) => Vector3;
  readonly uSegments?: number;
  readonly vSegments?: number;
  readonly wrapU?: boolean;
  readonly wrapV?: boolean;
}

function checkGrid(u: number, v: number, wrapU: boolean, wrapV: boolean) {
  assertFrameCount(u, "uSegments", wrapU ? 3 : 1);
  assertFrameCount(v, "vSegments", wrapV ? 3 : 1);
  if ((u + 1) * (v + 1) > 1048576)
    throw new RangeError("Too many vertices in one surface");
}

export function surface({
  point,
  normal,
  uSegments: nu = 64,
  vSegments: nv = 32,
  wrapU = false,
  wrapV = false,
}: SurfaceOptions): Geometry {
  checkGrid(nu, nv, wrapU, wrapV);
  const stride = nv + 1;
  const vertices = new Float32Array((nu + 1) * stride * 8);
  const tangents = new Float32Array((nu + 1) * stride * 4);
  const indices = new Uint32Array(nu * nv * 6);
  const at = (i: number, j: number) => (i * stride + j) * 8;
  function vertex(i: number, j: number): Vector3 {
    const k = at(i, j);
    return [vertices[k]!, vertices[k + 1]!, vertices[k + 2]!];
  }
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const v = at(i, j);
      const x = wrapU && i === nu ? 0 : i,
        y = wrapV && j === nv ? 0 : j;
      const p =
        x === i && y === j ? finite3(point(i / nu, j / nv)) : vertex(x, y);
      if (!p.every((value) => Number.isFinite(Math.fround(value))))
        throw new RangeError("Surface point exceeds Float32 precision");
      vertices.set(p, v);
      vertices[v + 6] = i / nu;
      vertices[v + 7] = j / nv;
      if (i < nu && j < nv) {
        const a = i * stride + j,
          b = a + stride;
        const offset = (i * nv + j) * 6;
        indices[offset] = a;
        indices[offset + 1] = b;
        indices[offset + 2] = a + 1;
        indices[offset + 3] = a + 1;
        indices[offset + 4] = b;
        indices[offset + 5] = b + 1;
      }
    }
  // Compute tangents with central differences on a wrapped axis. Seam
  // vertices keep independent UVs but reuse the normal from the first row.
  let valid = 0;
  const missing: number[] = [];
  const seams: Array<readonly [number, number]> = [];
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      const x = wrapU && i === nu ? 0 : i,
        y = wrapV && j === nv ? 0 : j;
      const offset = at(i, j) + 3;
      const k = at(i, j) / 2;
      if (x !== i || y !== j) {
        const src = at(x, y) + 3;
        vertices.set(vertices.subarray(src, src + 3), offset);
        const start = at(x, y) / 2;
        tangents.set(tangents.subarray(start, start + 4), k);
        if (!vertices[src] && !vertices[src + 1] && !vertices[src + 2])
          seams.push([offset, src]);
        continue;
      }
      const dx = relative(
        vertex(Math.min(i + 1, nu), j),
        vertex(i > 0 ? i - 1 : wrapU ? nu - 1 : 0, j),
      );
      const dy = relative(
        vertex(i, Math.min(j + 1, nv)),
        vertex(i, j > 0 ? j - 1 : wrapV ? nv - 1 : 0),
      );
      const area = cross(dx, dy);
      if (dot(area, area) > 0) valid++;
      if (!normal && dot(area, area) === 0) {
        missing.push(offset);
        continue;
      }
      const n = unit(
        normal ? finite3(normal(i / nu, j / nv)) : area,
        "Invalid surface normal",
      );
      vertices.set(n, offset);
      // Smooth directions across triangles without averaging through a UV seam.
      // A collapsed row with a borrowed normal has no unique tangent.
      const sign = Math.sign(dot(area, n));
      if (sign) {
        const t = along(dx, n, -dot(dx, n));
        const size = Math.hypot(...t);
        if (size > 0) {
          tangents[k] = t[0] / size;
          tangents[k + 1] = t[1] / size;
          tangents[k + 2] = t[2] / size;
          tangents[k + 3] = sign;
        }
      }
    }
  if (!valid)
    throw new RangeError(
      "Degenerate surface. Check the point function and subdivision count",
    );
  // A polar parameterization may collapse one row to a single pole. Use a
  // neighboring normal there, or supply an analytic normal for hard seams.
  for (const offset of missing) {
    const i = Math.floor((offset - 3) / 8 / stride),
      j = ((offset - 3) / 8) % stride;
    const siblings = [
      i > 0 ? offset - 8 * stride : -1,
      i < nu ? offset + 8 * stride : -1,
      j > 0 ? offset - 8 : -1,
      j < nv ? offset + 8 : -1,
    ];
    const src = siblings.find(
      (k) => k >= 0 && (vertices[k] || vertices[k + 1] || vertices[k + 2]),
    );
    if (src === undefined)
      throw new RangeError("Degenerate patch. Supply an analytic normal");
    vertices.set(vertices.subarray(src, src + 3), offset);
  }
  // If the canonical vertex was a pole, wait for its fallback normal before
  // copying it to the UV seam. Never choose a different neighbor on side one.
  for (const [offset, src] of seams)
    vertices.set(vertices.subarray(src, src + 3), offset);
  return { vertices, indices, tangents };
}

export interface SweepOptions {
  readonly path: (u: number) => Vector3;
  /** Major radius of the local elliptical cross section. */
  readonly radius?: number | ((u: number) => number);
  /** Minor radius divided by the major radius. */
  readonly aspect?: number | ((u: number) => number);
  /** Total twist in radians, or a function giving the absolute angle. */
  readonly twist?: number | ((u: number) => number);
  readonly up?: Vector3;
  readonly closed?: boolean;
  readonly segments?: number;
  readonly sides?: number;
}

function transport(axis: Vector3, from: Vector3, to: Vector3) {
  const cosine = dot(from, to);
  if (cosine < -0.9999999)
    throw new RangeError(
      "Path tangent reverses. Increase segments or smooth the path",
    );
  // Rodrigues rotation from one unit tangent to the next without acos.
  const k = cross(from, to);
  const first = cross(k, axis);
  const rotated = along(
    along(axis, first, 1),
    cross(k, first),
    1 / (1 + cosine),
  );
  return unit(along(rotated, to, -dot(rotated, to)));
}

function turn(axis: Vector3, normal: Vector3, angle: number): Vector3 {
  const c = Math.cos(angle),
    s = Math.sin(angle),
    b = cross(normal, axis);
  return [
    axis[0] * c + b[0] * s,
    axis[1] * c + b[1] * s,
    axis[2] * c + b[2] * s,
  ];
}

export function sweep({
  path,
  radius = 0.1,
  aspect = 1,
  twist = 0,
  up,
  closed = false,
  segments = 128,
  sides = 16,
}: SweepOptions): Geometry {
  checkGrid(segments, sides, closed, true);
  const centers = Array.from({ length: segments + 1 }, (_, i) =>
    finite3(path(i / segments)),
  );
  if (closed) {
    const delta = relative(centers[segments]!, centers[0]!);
    if (Math.hypot(...delta) > 1e-6 * Math.max(1, Math.hypot(...centers[0]!)))
      throw new RangeError("Closed path endpoints must coincide");
    centers[segments] = centers[0]!;
  }
  const distance = [0];
  for (let i = 1; i <= segments; i++) {
    const length = Math.hypot(...relative(centers[i]!, centers[i - 1]!));
    if (!(length > 0))
      throw new RangeError("Sweep needs distinct neighboring points");
    distance.push(distance[i - 1]! + length);
  }
  const tangents = centers.map((_, i) => {
    const a = centers[i === 0 ? (closed ? segments - 1 : 0) : i - 1]!;
    const b = centers[i === segments ? (closed ? 1 : segments) : i + 1]!;
    return unit(relative(b, a), "Path has a zero tangent");
  });
  const initial = tangents[0]!;
  const guide = up
    ? finite3(up)
    : Math.abs(initial[1]) < 0.9
      ? ([0, 1, 0] as const)
      : ([1, 0, 0] as const);
  const start = unit(
    along(guide, initial, -dot(guide, initial)),
    "Choose a nonparallel sweep up vector",
  );
  const axes = [start];
  for (let i = 1; i <= segments; i++)
    axes.push(transport(axes[i - 1]!, tangents[i - 1]!, tangents[i]!));
  const last = axes[segments]!;
  const correction = closed
    ? Math.atan2(dot(initial, cross(last, start)), dot(last, start))
    : 0;
  const sections = axes.map((axis, i) => {
    const u = i / segments;
    const angle = typeof twist === "number" ? twist * u : twist(u);
    const scale = typeof radius === "number" ? radius : radius(u);
    const ratio = typeof aspect === "number" ? aspect : aspect(u);
    if (
      !Number.isFinite(angle) ||
      !Number.isFinite(scale) ||
      !Number.isFinite(ratio) ||
      scale <= 0 ||
      ratio <= 0
    )
      throw new RangeError(
        "Sweep radius and aspect must be positive with a finite twist",
      );
    const a = turn(
      axis,
      tangents[i]!,
      angle + (correction * distance[i]!) / distance[segments]!,
    );
    return { a, b: cross(tangents[i]!, a), scale, ratio, angle };
  });
  if (closed) {
    const a = sections[0]!,
      b = sections[segments]!;
    if (
      Math.abs(a.scale - b.scale) > 1e-6 ||
      Math.abs(a.ratio - b.ratio) > 1e-6 ||
      Math.abs(Math.sin((b.angle - a.angle) / 2)) > 1e-6
    )
      throw new RangeError(
        "A closed sweep needs matching sections and whole turns of twist",
      );
  }
  return surface({
    uSegments: segments,
    vSegments: sides,
    wrapU: closed,
    wrapV: true,
    point(u, v) {
      const i = Math.round(u * segments);
      const { a, b, scale, ratio } = sections[i]!;
      const angle = -v * Math.PI * 2;
      return along(
        along(centers[i]!, a, scale * Math.cos(angle)),
        b,
        scale * ratio * Math.sin(angle),
      );
    },
  });
}

export function sphere(radius = 1, segments = 48) {
  if (!Number.isFinite(radius) || radius <= 0)
    throw new RangeError("Use a positive sphere radius");
  assertFrameCount(segments, "sphere segments", 4);
  const direction = (u: number, v: number): Vector3 => {
    const angle = 2 * Math.PI * u,
      latitude = (0.5 - v) * Math.PI,
      r = Math.cos(latitude);
    return [r * Math.cos(angle), Math.sin(latitude), r * Math.sin(angle)];
  };
  return surface({
    point(u, v) {
      const [x, y, z] = direction(u, v);
      return [radius * x, radius * y, radius * z];
    },
    normal: direction,
    wrapU: true,
    uSegments: segments,
    vSegments: Math.ceil(segments / 2),
  });
}
type RibbonChannel = number | ((u: number) => number);
export interface RibbonOptions {
  /** Path coordinates are world-space x and y. */
  readonly path: MeasuredPath;
  readonly from?: number;
  readonly to?: number;
  /** Full width. All channel callbacks receive local progress in [0, 1]. */
  readonly width?: RibbonChannel;
  /** Z in world units. Controls which strand passes above another. */
  readonly elevation?: RibbonChannel;
  /** Bank about the local 3D tangent in radians. */
  readonly roll?: RibbonChannel;
  /** Signed height of the middle of the cross-section above its two edges. */
  readonly camber?: RibbonChannel;
  readonly segments?: number;
  readonly across?: number;
}

/** A curved sheet, compatible with the same Stage depth and light passes as surface(). */
export function ribbon({
  path,
  from = 0,
  to = 1,
  width = 0.2,
  elevation = 0,
  roll = 0,
  camber = 0,
  segments = 128,
  across = 6,
}: RibbonOptions): Geometry {
  const span = Math.abs(to - from);
  if (
    !Number.isFinite(span) ||
    span <= 0 ||
    span > 1 + 1e-12 ||
    (!path.closed && (Math.min(from, to) < 0 || Math.max(from, to) > 1))
  )
    throw new RangeError("Choose a nonempty ribbon interval of up to one lap");
  const loop = path.closed && Math.abs(span - 1) <= 1e-12;
  checkGrid(segments, across, loop, false);
  const sign = from < to ? 1 : -1;
  const sample = (v: RibbonChannel, t: number) =>
    typeof v === "function" ? v(t) : v;
  const sections = Array.from({ length: segments + 1 }, (_, i) => {
    const u = i / segments;
    const p = path.at(
      from + (to - from) * u,
      Math.min(path.length, (2 * span * path.length) / segments),
    );
    const w = sample(width, u),
      z = sample(elevation, u),
      tilt = sample(roll, u),
      rise = sample(camber, u);
    if (![w, z, tilt, rise].every(Number.isFinite) || w <= 0)
      throw new RangeError("Use positive width and finite ribbon channels");
    return { p, w, z, tilt, rise };
  });
  if (loop) {
    const a = sections[0]!,
      b = sections[segments]!;
    if (
      Math.abs(a.w - b.w) > 1e-6 ||
      Math.abs(a.z - b.z) > 1e-6 ||
      Math.abs(a.rise - b.rise) > 1e-6 ||
      Math.abs(Math.sin((b.tilt - a.tilt) / 2)) > 1e-6
    )
      throw new RangeError("A closed ribbon needs matching end sections");
  }
  const step = (span * path.length) / segments;
  const frames = sections.map(({ p, w, z, tilt, rise }, i) => {
    const a = i ? i - 1 : loop ? segments - 1 : 0,
      b = i < segments ? i + 1 : loop ? 1 : segments;
    const dz =
      (sections[b]!.z - sections[a]!.z) /
      (step * (loop || (i > 0 && i < segments) ? 2 : 1));
    const forward = unit([sign * p.tangent[0], sign * p.tangent[1], dz]);
    const edge = turn(
      [sign * p.normal[0], sign * p.normal[1], 0],
      forward,
      tilt,
    );
    return {
      center: [p.x, p.y, z] as const,
      edge,
      normal: cross(forward, edge),
      w,
      rise,
    };
  });
  return surface({
    uSegments: segments,
    vSegments: across,
    wrapU: loop,
    point(u, v) {
      const { center, edge, normal, w, rise } =
        frames[Math.round(u * segments)]!;
      return along(
        along(center, edge, w * (v - 0.5)),
        normal,
        4 * v * (1 - v) * rise,
      );
    },
  });
}
