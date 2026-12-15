export type Vector3 = readonly [number, number, number];
export function finite3(v: Vector3): Vector3 {
  if (v.length !== 3 || !v.every(Number.isFinite))
    throw new RangeError("Use three finite coordinates");
  return [v[0], v[1], v[2]];
}
export function dot(a: Vector3, b: Vector3) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross(a: Vector3, b: Vector3): Vector3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
export function unit(
  v: Vector3,
  problem = "Expected a nonzero vector",
): Vector3 {
  const length = Math.hypot(v[0], v[1], v[2]);
  if (!Number.isFinite(length) || length === 0) throw new RangeError(problem);
  return [v[0] / length, v[1] / length, v[2] / length];
}
export function relative(a: Vector3, b: Vector3): Vector3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function along(a: Vector3, b: Vector3, t: number): Vector3 {
  return [a[0] + b[0] * t, a[1] + b[1] * t, a[2] + b[2] * t];
}
