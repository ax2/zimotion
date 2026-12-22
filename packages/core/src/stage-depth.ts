import type { cameraBasis } from "./dynamics.js";
import type { Rect } from "./layout.js";
import { along, dot, relative, type Vector3 } from "./math3.js";

export function meshBounds(vertices: Float32Array) {
  let x = Infinity,
    y = Infinity,
    z = Infinity,
    X = -Infinity,
    Y = -Infinity,
    Z = -Infinity;
  // The stage has already verified an interleaved finite xyz/normal/uv buffer.
  for (let i = 0; i < vertices.length; i += 8) {
    const u = vertices[i]!,
      v = vertices[i + 1]!,
      w = vertices[i + 2]!;
    x = Math.min(x, u);
    y = Math.min(y, v);
    z = Math.min(z, w);
    X = Math.max(X, u);
    Y = Math.max(Y, v);
    Z = Math.max(Z, w);
  }
  return { low: [x, y, z], high: [X, Y, Z] } as const;
}

type DepthCamera = Pick<
  ReturnType<typeof cameraBasis>,
  "near" | "far" | "origin" | "forward"
>;
interface Placement {
  readonly position: Vector3;
  readonly size: Vector3;
  readonly rotation: Float32Array;
  readonly bounds?: ReturnType<typeof meshBounds>;
}

/** Translate the camera without changing its axes or focal length. Work in
 * camera space so asymmetric title/caption reserves work at any view angle. */
export function fitVertices(
  view: ReturnType<typeof cameraBasis>,
  box: Rect,
  draws: readonly (Placement & { readonly vertices: Float32Array })[],
) {
  const { origin, forward, right, vertical, focus, width, height } = view;
  const left = (box.x - width / 2) / focus;
  const rightEdge = (box.x + box.width - width / 2) / focus;
  const top = (height / 2 - box.y) / focus;
  const bottom = (height / 2 - box.y - box.height) / focus;
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  let front = Infinity,
    back = -Infinity;
  for (const { vertices, position, size, rotation: m } of draws) {
    const offset = relative(position, origin);
    for (let i = 0; i < vertices.length; i += 8) {
      const u = vertices[i]! * size[0],
        v = vertices[i + 1]! * size[1],
        w = vertices[i + 2]! * size[2];
      // Same column-major rotation and nonuniform scale as worldPoint in GLSL.
      const point: Vector3 = [
        m[0]! * u + m[3]! * v + m[6]! * w + offset[0],
        m[1]! * u + m[4]! * v + m[7]! * w + offset[1],
        m[2]! * u + m[5]! * v + m[8]! * w + offset[2],
      ];
      const x = dot(point, right),
        y = dot(point, vertical),
        z = dot(point, forward);
      // For a pullback d, left <= (x - dx)/(z + d) <= rightEdge.
      // The two bounds on dx have constant slopes across all vertices.
      minX = Math.min(minX, x - left * z);
      maxX = Math.max(maxX, x - rightEdge * z);
      minY = Math.min(minY, y - bottom * z);
      maxY = Math.max(maxY, y - top * z);
      front = Math.min(front, z);
      back = Math.max(back, z);
    }
  }
  const d = Math.max(
    (maxX - minX) / (rightEdge - left),
    (maxY - minY) / (top - bottom),
    view.near - front,
  );
  const available = view.far - back;
  if (!Number.isFinite(d) || !(d <= available))
    throw new RangeError(
      "The selected objects cannot fit inside the camera depth range",
    );
  // Allow for roundoff on a vertex exactly on the near plane.
  const pullback = Math.min(
    available,
    d + 16 * Number.EPSILON * Math.max(1, Math.abs(d), Math.abs(front)),
  );
  const dx = (minX - left * pullback + (maxX - rightEdge * pullback)) / 2;
  const dy = (minY - bottom * pullback + (maxY - top * pullback)) / 2;
  const eye = along(
    along(along(origin, forward, -pullback), right, dx),
    vertical,
    dy,
  );
  return {
    eye,
    target: along(eye, forward, front + pullback + (back - front) / 2),
  };
}

/** The projection of each transformed box is an interval. Merge the axis
 * contributions instead of transforming every vertex for every instance. */
export function sceneDepth(view: DepthCamera, draws: readonly Placement[]) {
  const { forward, origin } = view;
  let front = Infinity,
    back = -Infinity;
  for (const { position, size, rotation, bounds } of draws) {
    if (!bounds) throw new Error("Missing stage geometry bounds");
    let low = dot(relative(position, origin), forward),
      high = low;
    for (let axis = 0; axis < 3; axis++) {
      const j = axis * 3;
      const scale =
        (forward[0] * rotation[j]! +
          forward[1] * rotation[j + 1]! +
          forward[2] * rotation[j + 2]!) *
        size[axis]!;
      const a = bounds.low[axis]! * scale,
        b = bounds.high[axis]! * scale;
      low += Math.min(a, b);
      high += Math.max(a, b);
    }
    if (high < view.near || low > view.far) continue;
    front = Math.min(front, low);
    back = Math.max(back, high);
  }
  const near = Math.max(view.near, front * 0.98),
    far = Math.min(view.far, back * 1.02);
  return near < far ? { near, far } : { near: view.near, far: view.far };
}
