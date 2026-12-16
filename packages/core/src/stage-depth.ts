import type { cameraBasis } from "./dynamics.js";
import { dot, relative, type Vector3 } from "./math3.js";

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
