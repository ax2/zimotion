import type { Point2 } from "./paths.js";

type Contour = { points: Point2[]; closed: boolean };
const midpoint = (p: Point2, q: Point2): Point2 => [
  (p[0] + q[0]) / 2,
  (p[1] + q[1]) / 2,
];
const distance = (p: Point2, q: Point2) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const reflect = (p: Point2, q: Point2 | undefined): Point2 =>
  q ? [2 * p[0] - q[0], 2 * p[1] - q[1]] : p;

// Both control points must be near the finite chord. The polygon-length
// test also keeps the path of an almost collinear reversal.
function deviation(p: Point2, a: Point2, b: Point2) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    d = x * x + y * y;
  if (!d) return distance(p, a);
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / d),
  );
  return Math.hypot(p[0] - a[0] - t * x, p[1] - a[1] - t * y);
}

/** Internal path-data parser only. No DOM, markup, resource or style handling. */
export function parsePathData(
  data: string,
  tolerance: number,
  limit: number,
): Contour[] {
  if (typeof data !== "string" || data.length > 1048576)
    throw new RangeError("Expected SVG path data up to 1 Mi characters");
  if (!Number.isFinite(tolerance) || tolerance <= 0)
    throw new RangeError("Expected positive finite SVG tolerance");
  const contours: Contour[] = [];
  let points: Point2[] = [];
  let i = 0,
    segments = 0,
    commands = 0,
    command = "",
    first = true;
  let current: Point2 = [0, 0],
    cubicControl: Point2 | undefined,
    quadControl: Point2 | undefined;
  const number = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
  function fail(message: string): never {
    throw new RangeError("SVG path at offset " + i + ": " + message);
  }
  function space() {
    while (i < data.length && /[ \n\r\t]/u.test(data[i]!)) i++;
  }
  function read(flag = false) {
    space();
    if (!first && data[i] === ",") {
      i++;
      space();
    }
    first = false;
    if (flag) {
      const bit = data[i];
      if (bit !== "0" && bit !== "1") fail("Expected 0 or 1 arc flag");
      i++;
      return Number(bit);
    }
    number.lastIndex = i;
    const m = number.exec(data);
    if (!m) fail("Expected a number");
    const value = Number(m[0]);
    if (!Number.isFinite(value) || Math.abs(value) > 1e9)
      fail("Input coordinate exceeds ±1e9");
    i = number.lastIndex;
    return value;
  }
  function append(p: Point2) {
    if (
      !Number.isFinite(p[0]) ||
      !Number.isFinite(p[1]) ||
      Math.abs(p[0]) > 1e9 ||
      Math.abs(p[1]) > 1e9
    )
      fail("Computed point exceeds ±1e9");
    if (p[0] === current[0] && p[1] === current[1]) return;
    if (++segments > limit) fail("Too many segments; increase tolerance");
    if (!points.length) points.push(current);
    points.push(p);
    current = p;
  }
  function finish(closed: boolean) {
    if (points.length > 1) contours.push({ points, closed });
    points = [];
  }
  function cubic(a: Point2, b: Point2, c: Point2, d: Point2, depth = 0) {
    if (
      deviation(b, a, d) <= tolerance &&
      deviation(c, a, d) <= tolerance &&
      distance(a, b) + distance(b, c) + distance(c, d) - distance(a, d) <=
        2 * tolerance
    ) {
      append(d);
      return;
    }
    if (depth >= 24) fail("Curve exceeded the subdivision limit");
    const ab = midpoint(a, b),
      bc = midpoint(b, c),
      cd = midpoint(c, d);
    const abc = midpoint(ab, bc),
      bcd = midpoint(bc, cd),
      middle = midpoint(abc, bcd);
    cubic(a, ab, abc, middle, depth + 1);
    cubic(middle, bcd, cd, d, depth + 1);
  }

  function arc(
    rx: number,
    ry: number,
    rot: number,
    large: number,
    sweep: number,
    to: Point2,
  ) {
    const from = current;
    if (from[0] === to[0] && from[1] === to[1]) return;
    if (!rx || !ry) {
      append(to);
      return;
    }
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    const angle = ((rot % 360) * Math.PI) / 180,
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    const dx = (from[0] - to[0]) / 2,
      dy = (from[1] - to[1]) / 2;
    // Work on a unit circle in the rotated ellipse's coordinate system.
    let x = (cos * dx + sin * dy) / rx,
      y = (cos * dy - sin * dx) / ry;
    let h = Math.hypot(x, y);
    if (!Number.isFinite(h) || !h) fail("Arc cannot be represented");
    if (h > 1) {
      rx *= h;
      ry *= h;
      x /= h;
      y /= h;
      h = 1;
    }
    const side = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 - h * h));
    const cx = side * (y / h),
      cy = -side * (x / h);
    const start = Math.atan2(y - cy, x - cx);
    let turn = Math.atan2(-y - cy, -x - cx) - start;
    if (sweep && turn < 0) turn += 2 * Math.PI;
    if (!sweep && turn > 0) turn -= 2 * Math.PI;
    const maxRadius = Math.max(rx, ry);
    // Invert sagitta without subtracting nearly equal floating point numbers.
    const step = Math.min(
      Math.PI / 2,
      4 * Math.asin(Math.min(1, Math.sqrt(tolerance / (2 * maxRadius)))),
    );
    const n = Math.max(1, Math.ceil(Math.abs(turn) / step));
    if (!Number.isFinite(n) || segments + n > limit)
      fail("Too many arc segments; increase tolerance");
    const center = midpoint(from, to);
    for (let k = 1; k < n; k++) {
      const t = start + (turn * k) / n;
      const u = rx * (cx + Math.cos(t)),
        v = ry * (cy + Math.sin(t));
      append([center[0] + cos * u - sin * v, center[1] + sin * u + cos * v]);
    }
    append(to);
  }

  while (true) {
    space();
    if (i === data.length) break;
    const ch = data[i]!;
    if (/[a-zA-Z]/u.test(ch)) {
      if (!/[MLHVCSQTAZmlhvcsqtaz]/u.test(ch)) fail("Unknown command");
      command = ch;
      i++;
      first = true;
    } else if (!command) fail("Expected a command");
    const op = command.toUpperCase();
    if (commands === 0 && op !== "M") fail("Expected an initial moveto");
    if (++commands > limit * 2) fail("Too many commands");
    const relative = command !== op;
    const [x, y] = current;
    function readPoint(): Point2 {
      return [read() + (relative ? x : 0), read() + (relative ? y : 0)];
    }
    let nextCubic: Point2 | undefined, nextQuad: Point2 | undefined;
    switch (op) {
      case "M": {
        const p = readPoint();
        finish(false);
        current = p;
        points = [p];
        command = relative ? "l" : "L";
        break;
      }
      case "Z": {
        if (points.length) append(points[0]!);
        finish(true);
        command = "";
        break;
      }
      case "L":
        append(readPoint());
        break;
      case "H":
        append([read() + (relative ? x : 0), y]);
        break;
      case "V":
        append([x, read() + (relative ? y : 0)]);
        break;
      case "C":
      case "S": {
        const b = op === "C" ? readPoint() : reflect(current, cubicControl);
        nextCubic = readPoint();
        cubic(current, b, nextCubic, readPoint());
        break;
      }
      case "Q":
      case "T": {
        nextQuad = op === "Q" ? readPoint() : reflect(current, quadControl);
        const [cx, cy] = nextQuad,
          end = readPoint();
        cubic(
          current,
          [(x + 2 * cx) / 3, (y + 2 * cy) / 3],
          [(end[0] + 2 * cx) / 3, (end[1] + 2 * cy) / 3],
          end,
        );
        break;
      }
      case "A":
        arc(read(), read(), read(), read(true), read(true), readPoint());
        break;
    }
    cubicControl = nextCubic;
    quadControl = nextQuad;
  }
  finish(false);
  if (!contours.length) fail("No positive-length contour");
  return contours;
}
