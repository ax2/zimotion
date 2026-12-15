import { parsePathData } from "./svg-path.js";

export type Point2 = readonly [number, number];

export interface PathVertex {
  readonly x: number;
  readonly y: number;
  readonly distance: number;
}

export interface PathPose extends PathVertex {
  /** Positive direction in path order, angle in radians. */
  readonly tangent: Point2;
  readonly normal: Point2;
  readonly angle: number;
}

export interface MeasuredPath {
  readonly length: number;
  readonly closed: boolean;
  /** A closed path repeats its start at distance length. */
  readonly vertices: readonly PathVertex[];
  /** Fraction of total distance. Open paths clamp, closed paths wrap. */
  at(fraction: number, tangentWindow?: number): PathPose;
  /** Optional orientation window in coordinate units, centered at the query. */
  atLength(distance: number, tangentWindow?: number): PathPose;
  /** Ordered points for this interval, including both endpoints. One lap at most. */
  slice(from?: number, to?: number): readonly Point2[];
}

const limit = 65536;
function finite(value: number) {
  if (!Number.isFinite(value))
    throw new RangeError("Expected a finite path parameter");
  return value;
}
function clamp(t: number) {
  return Math.max(0, Math.min(1, t));
}
function wrap(t: number, length: number) {
  const r = t % length;
  return r < 0 ? r + length : r === 0 ? 0 : r;
}
function pair(x: number, y: number): Point2 {
  return Object.freeze([x, y] as const);
}
function point({ x, y }: PathVertex): Point2 {
  return pair(x, y);
}
function pose(
  x: number,
  y: number,
  distance: number,
  tangent: Point2,
): PathPose {
  return {
    x,
    y,
    distance,
    tangent,
    normal: pair(-tangent[1], tangent[0]),
    angle: Math.atan2(tangent[1], tangent[0]),
  };
}

/** Build an independent arc-length table. Units match the input coordinates. */
export function polyline(
  points: readonly Point2[],
  { closed = false }: { closed?: boolean } = {},
): MeasuredPath {
  if (
    !Array.isArray(points) ||
    points.length < 2 ||
    points.length > limit + 1 ||
    typeof closed !== "boolean"
  )
    throw new RangeError("Expected 2–65537 points and an optional closed flag");
  const vertices: PathVertex[] = [];
  const directions: Point2[] = [];
  let length = 0;
  function add(p: Point2) {
    if (
      !Array.isArray(p) ||
      p.length !== 2 ||
      ![p[0], p[1]].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e9)
    )
      throw new RangeError("Expected a finite point within ±1e9");
    const [x, y] = p;
    const prev = vertices.at(-1);
    if (prev) {
      const dx = x - prev.x,
        dy = y - prev.y;
      if (!dx && !dy) return;
      const step = Math.hypot(dx, dy);
      if (!(length + step > length))
        throw new RangeError("Path segment lost precision");
      if (directions.length >= limit)
        throw new RangeError("Too many path segments");
      length += step;
      directions.push(pair(dx / step, dy / step));
    }
    vertices.push(Object.freeze({ x, y, distance: length }));
  }
  for (const p of points) add(p);
  if (closed) add(points[0]!);
  if (!length) throw new RangeError("Path needs at least two distinct points");
  Object.freeze(vertices);
  function locate(d: number) {
    // First vertex strictly to the right of d.
    let lo = 1,
      hi = vertices.length;
    while (lo < hi) {
      const m = (lo + hi) >>> 1;
      if (vertices[m]!.distance <= d) lo = m + 1;
      else hi = m;
    }
    return lo;
  }
  function locatePose(distance: number) {
    finite(distance);
    const d = closed
      ? wrap(distance, length)
      : Math.min(length, Math.max(0, distance));
    const j = locate(d);
    const a = vertices[j - 1]!;
    const outgoing = directions[j - 1];
    if (!outgoing) return pose(a.x, a.y, d, directions.at(-1)!);
    if (a.distance === d) {
      const incoming =
        j > 1 ? directions[j - 2] : closed ? directions.at(-1) : undefined;
      if (incoming) {
        const dx = incoming[0] + outgoing[0],
          dy = incoming[1] + outgoing[1],
          r = Math.hypot(dx, dy);
        if (r > 1e-12) return pose(a.x, a.y, d, pair(dx / r, dy / r));
      }
      return pose(a.x, a.y, d, outgoing);
    }
    const b = vertices[j]!;
    const t = (d - a.distance) / (b.distance - a.distance);
    return pose(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, d, outgoing);
  }
  const normalize = (t: number) =>
    closed ? wrap(finite(t), 1) : clamp(finite(t));
  function atLength(distance: number, tangentWindow = 0): PathPose {
    const p = locatePose(distance);
    if (finite(tangentWindow) < 0 || tangentWindow > length)
      throw new RangeError("Orientation window must lie in [0, path.length]");
    if (!tangentWindow || (closed && tangentWindow === length)) return p;
    const a = locatePose(p.distance - tangentWindow / 2),
      b = locatePose(p.distance + tangentWindow / 2);
    const dx = b.x - a.x,
      dy = b.y - a.y,
      mag = Math.hypot(dx, dy);
    return mag > tangentWindow * 1e-12
      ? pose(p.x, p.y, p.distance, pair(dx / mag, dy / mag))
      : p;
  }
  const at = (fraction: number, tangentWindow = 0) =>
    atLength(normalize(fraction) * length, tangentWindow);
  function slice(from = 0, to = 1): readonly Point2[] {
    finite(from);
    finite(to);
    if (closed && Math.abs(to - from) > 1 + 1e-12)
      throw new RangeError("A path interval may not exceed one lap");
    if (to < from) return [...slice(to, from)].reverse();
    const start = normalize(from) * length;
    const span = closed
      ? Math.min(1, to - from)
      : normalize(to) - normalize(from);
    const result: Point2[] = [point(atLength(start))];
    if (!span) return result;
    const end = closed ? start + span * length : normalize(to) * length;
    function collect(a: number, b: number) {
      for (
        let i = locate(a);
        i < vertices.length && vertices[i]!.distance < b;
        i++
      )
        result.push(point(vertices[i]!));
    }
    collect(start, end);
    if (end > length) collect(0, end - length);
    result.push(point(at(to)));
    return result;
  }
  return Object.freeze({ vertices, closed, length, at, atLength, slice });
}

/** Sample a pure parametric curve at equal parameter steps, then measure it. */
export function samplePath(
  pointAt: (u: number) => Point2,
  {
    segments = 256,
    closed = false,
  }: { segments?: number; closed?: boolean } = {},
): MeasuredPath {
  if (
    !Number.isInteger(segments) ||
    segments < (closed ? 3 : 1) ||
    segments > limit
  )
    throw new RangeError("Expected 1–65536 segments (at least 3 when closed)");
  return polyline(
    Array.from({ length: closed ? segments : segments + 1 }, (_, i) => {
      const p = pointAt(i / segments);
      return pair(p[0], p[1]);
    }),
    { closed },
  );
}

/** Read SVG path data, one measured path per nonzero contour. Tolerance in input units. */
export function svgPaths(
  d: string,
  { tolerance = 0.1 }: { tolerance?: number } = {},
): readonly MeasuredPath[] {
  return parsePathData(d, tolerance, limit).map(({ points, closed }) =>
    polyline(points, { closed }),
  );
}

/** Native, unpainted outline. Use ctx.stroke, fill or clip with any brush. */
export function tracePath(path: MeasuredPath, from = 0, to = 1): Path2D {
  const points = path.slice(from, to);
  const result = new Path2D();
  if (points.length > 1) {
    result.moveTo(...points[0]!);
    const loop = path.closed && Math.abs(Math.abs(to - from) - 1) <= 1e-12;
    for (let i = 1; i < points.length - Number(loop); i++)
      result.lineTo(...points[i]!);
    if (loop) result.closePath();
  }
  return result;
}

export interface MorphOptions {
  /** Closed targets can start at any fraction. By default, search for a good match. */
  readonly phase?: number;
  /** Preserve order on open paths. Closed paths try both directions by default. */
  readonly reverse?: boolean;
  /** Search resolution for automatic closed alignment. */
  readonly samples?: number;
}

export interface PathMorph {
  readonly phase: number;
  readonly reverse: boolean;
  at(progress: number): MeasuredPath;
}

/** Match two contours once. Interpolate all their combined arc-length breakpoints. */
export function morphPaths(
  a: MeasuredPath,
  b: MeasuredPath,
  options: MorphOptions = {},
): PathMorph {
  const { samples = 64 } = options;
  if (a.closed !== b.closed) throw new RangeError("Path topology must match");
  if (!Number.isInteger(samples) || samples < 4 || samples > 512)
    throw new RangeError("Expected 4–512 matching samples");
  if (
    options.phase !== undefined &&
    (!a.closed || !(finite(options.phase) >= 0 && options.phase < 1))
  )
    throw new RangeError("Phase needs a closed path and a fraction in [0, 1)");
  if (options.reverse !== undefined && typeof options.reverse !== "boolean")
    throw new TypeError("Expected a reverse flag");
  let reverse = options.reverse ?? false;
  let phase = options.phase ?? 0;
  if (
    a.closed &&
    (options.phase === undefined || options.reverse === undefined)
  ) {
    const samplesA = Array.from({ length: samples }, (_, i) =>
      a.at(i / samples),
    );
    const samplesB = Array.from({ length: samples }, (_, i) =>
      b.at(phase + i / samples),
    );
    let cost = Infinity;
    for (const flip of options.reverse === undefined
      ? [false, true]
      : [options.reverse]) {
      for (let j = 0; j < (options.phase === undefined ? samples : 1); j++) {
        let sum = 0;
        for (let i = 0; i < samples; i++) {
          const p = samplesA[i]!,
            q = samplesB[wrap(j + (flip ? -i : i), samples)]!;
          sum += (p.x - q.x) ** 2 + (p.y - q.y) ** 2;
          if (sum >= cost) break;
        }
        if (sum < cost) {
          cost = sum;
          phase = options.phase ?? j / samples;
          reverse = flip;
        }
      }
    }
  }
  const direction = reverse ? -1 : 1;
  function corresponding(t: number) {
    return a.closed ? phase + t * direction : reverse ? 1 - t : t;
  }
  const breaks = a.vertices.map((v) => v.distance / a.length);
  for (const v of b.vertices) {
    const t = v.distance / b.length;
    breaks.push(
      a.closed ? wrap((t - phase) * direction, 1) : reverse ? 1 - t : t,
    );
  }
  breaks.sort((x, y) => x - y);
  const nodes = breaks.filter(
    (t, i) => t < 1 - 1e-13 && (!i || t - breaks[i - 1]! > 1e-13),
  );
  if (!a.closed) nodes.push(1);
  if (nodes.length > limit + 1) throw new RangeError("Too many morph segments");
  const matches = nodes.map((t) => [a.at(t), b.at(corresponding(t))] as const);
  function at(progress: number) {
    const k = clamp(finite(progress));
    if (!k) return a;
    return polyline(
      matches.map(([p, q]) => [
        p.x * (1 - k) + q.x * k,
        p.y * (1 - k) + q.y * k,
      ]),
      { closed: a.closed },
    );
  }
  return Object.freeze({ phase, reverse, at });
}
