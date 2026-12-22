import { cross, unit, dot, relative, finite3, type Vector3 } from "./math3.js";
export type { Vector3 } from "./math3.js";
import { assertFrameCount, frameRandom, type FrameContext } from "./clock.js";

export type FrameTime = Pick<
  FrameContext,
  "frame" | "fpsNumerator" | "fpsDenominator"
>;
export interface SpringState {
  readonly value: number;
  readonly velocity: number;
}
export interface SpringTarget {
  readonly frame: number;
  readonly value: number;
}
export interface SpringOptions {
  readonly from?: number;
  readonly velocity?: number;
  /** Natural, undamped cycles per second. */
  readonly frequency?: number;
  /** 1 is critical damping. Lower values overshoot. */
  readonly dampingRatio?: number;
}

function secondsPerFrame({ frame, fpsNumerator, fpsDenominator }: FrameTime) {
  assertFrameCount(frame, "frame");
  assertFrameCount(fpsNumerator, "fpsNumerator", 1);
  assertFrameCount(fpsDenominator, "fpsDenominator", 1);
  return fpsDenominator / fpsNumerator;
}

function finite(name: string, ...values: number[]) {
  if (!values.every(Number.isFinite))
    throw new RangeError(name + " must be finite");
}

// Solve x'' + 2*dampingRatio*w*x' + w^2*(x-target) = 0 from initial
// displacement and velocity. The two basis functions are continuous through
// critical damping. The real roots avoid exp(-a*t) * cosh(b*t) overflow.
function evolve(
  state: SpringState,
  target: number,
  t: number,
  w: number,
  ratio: number,
): SpringState {
  if (t === 0) return state;
  const a = w * ratio;
  const b = w * Math.sqrt(Math.abs(1 - ratio * ratio));
  let f: number, g: number;
  if (ratio > 1) {
    const slow = Math.exp((-w * w * t) / (a + b));
    const gap = Math.expm1(-2 * b * t);
    f = slow * (1 + 0.5 * gap);
    g = (-slow * gap) / (2 * b);
  } else {
    const envelope = Math.exp(-a * t);
    f = envelope * Math.cos(b * t);
    g = envelope * (b === 0 ? t : Math.sin(b * t) / b);
  }
  const y = state.value - target,
    v = state.velocity;
  const value = target + f * y + g * (v + a * y);
  const velocity = f * v - g * (a * v + w * w * y);
  finite("spring result", value, velocity);
  return { value, velocity };
}

export function springTrack(
  targets: readonly SpringTarget[],
  {
    from = 0,
    velocity = 0,
    frequency = 2,
    dampingRatio = 0.75,
  }: SpringOptions = {},
) {
  finite("spring parameters", from, velocity, frequency, dampingRatio);
  const w = frequency * 2 * Math.PI;
  if (
    !(
      frequency > 0 &&
      dampingRatio >= 0 &&
      Number.isFinite(w * w * (1 + dampingRatio * dampingRatio))
    )
  )
    throw new RangeError(
      "Expected positive frequency and nonnegative dampingRatio",
    );
  if (!targets.length) throw new RangeError("A spring needs a target");
  let previous = -1;
  const keys = Array.from(targets, ({ frame, value }) => {
    assertFrameCount(frame, "target frame");
    finite("target", value);
    if (frame <= previous)
      throw new RangeError("Spring target frames must increase strictly");
    previous = frame;
    return { frame, value };
  });
  return (time: FrameTime): SpringState => {
    const dt = secondsPerFrame(time);
    if (time.frame < keys[0]!.frame) return { value: from, velocity: 0 };
    let state = { value: from, velocity };
    for (const [i, key] of keys.entries()) {
      const end = Math.min(time.frame, keys[i + 1]?.frame ?? time.frame);
      state = evolve(state, key.value, (end - key.frame) * dt, w, dampingRatio);
      if (end === time.frame) break;
    }
    return state;
  };
}

export function spring(
  time: FrameTime,
  {
    startFrame = 0,
    to = 1,
    ...options
  }: SpringOptions & {
    readonly startFrame?: number;
    readonly to?: number;
  } = {},
): SpringState {
  return springTrack([{ frame: startFrame, value: to }], options)(time);
}

type VectorInput = Vector3 | readonly [number, number];

function vector([x, y, z = 0]: VectorInput): Vector3 {
  finite("vector", x, y, z);
  return [x, y, z];
}

export interface ParticleSpec {
  readonly startFrame?: number;
  readonly lifeFrames: number;
  readonly position?: VectorInput;
  readonly velocity?: VectorInput;
  readonly acceleration?: VectorInput;
  /** Linear drag coefficient, in inverse seconds. */
  readonly drag?: number;
}

export interface ParticleSample {
  readonly index: number;
  readonly frame: number;
  readonly progress: number;
  readonly ageSeconds: number;
  readonly position: Vector3;
  readonly velocity: Vector3;
}

export interface ParticleOptions {
  readonly count: number;
  readonly seed: string;
  readonly spawn: (
    index: number,
    random: (channel: string) => number,
  ) => ParticleSpec;
}

export function randomChannel(seed: string, index: number, channel: string) {
  assertFrameCount(index, "index");
  if (
    typeof seed !== "string" ||
    !seed.length ||
    typeof channel !== "string" ||
    !channel.length
  )
    throw new TypeError("Use a nonempty seed and channel name");
  const x = frameRandom(index, seed.length + ":" + seed + channel) * 4294967296;
  // Decorrelate similar channel names without consuming mutable generator state.
  return mixBits(x) / 4294967296;
}

function mixBits(x: number) {
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

export interface NoiseFieldOptions {
  readonly seed: string;
  /** Whole cells per repeat on each axis. Zero leaves that axis open. */
  readonly period?: Vector3;
  /** Number of layers (1–8). Each doubles the frequency. Default 1. */
  readonly octaves?: number;
  /** Amplitude multiplier per layer, 0–1. Default 0.5. */
  readonly gain?: number;
}

const cellLimit = 16_777_215;

function wrapCell(i: number, period: number) {
  if (!period) return i;
  const remainder = i % period;
  return remainder < 0 ? remainder + period : remainder;
}

function smoothWeight(t: number) {
  return t * t * t * (10 + t * (6 * t - 15));
}

function noisePlane(
  seed: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  tx: number,
  ty: number,
) {
  const row = mixBits(seed ^ y0);
  const left = mixBits(row ^ x0);
  const a = tx === 0 ? left : left + (mixBits(row ^ x1) - left) * tx;
  if (ty === 0) return a;
  const next = mixBits(seed ^ y1);
  const start = mixBits(next ^ x0);
  const b = tx === 0 ? start : start + (mixBits(next ^ x1) - start) * tx;
  return a + (b - a) * ty;
}

/** Continuous 0–1 value noise. Coordinates and periods up to 16,777,215.
 * With period [8,0,4], sample (u*8, v*3, 4*frame/durationFrames)
 * for a pattern that joins at u=0/1 and loops in time. */
export function createNoiseField({
  seed,
  period = [0, 0, 0],
  octaves = 1,
  gain = 0.5,
}: NoiseFieldOptions) {
  if (typeof seed !== "string" || !seed.length)
    throw new TypeError("Use a nonempty noise seed");
  assertFrameCount(octaves, "octaves", 1);
  if (octaves > 8) throw new RangeError("Use at most eight noise octaves");
  if (!Number.isFinite(gain) || gain < 0 || gain > 1)
    throw new RangeError("Use a noise gain between 0 and 1");
  if (!Array.isArray(period) || period.length !== 3)
    throw new TypeError("Use three noise periods");
  for (const p of period)
    if (!Number.isSafeInteger(p) || p < 0 || p > cellLimit)
      throw new RangeError("Use integer noise periods from 0 to " + cellLimit);
  const [px, py, pz] = period;
  const key = frameRandom(0, seed) * 4294967296;
  return (x: number, y = 0, z = 0): number => {
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(z) ||
      Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > cellLimit
    )
      throw new RangeError("Use finite noise coordinates within ±" + cellLimit);
    let amplitude = 1,
      frequency = 1,
      total = 0,
      weight = 0;
    for (let i = 0; i < octaves && amplitude > 0; i++) {
      const ix = Math.floor(x),
        iy = Math.floor(y),
        iz = Math.floor(z);
      const tx = smoothWeight(x - ix),
        ty = smoothWeight(y - iy),
        tz = smoothWeight(z - iz);
      const x0 = wrapCell(ix, px * frequency),
        x1 = wrapCell(ix + 1, px * frequency);
      const y0 = wrapCell(iy, py * frequency),
        y1 = wrapCell(iy + 1, py * frequency);
      const low = noisePlane(
        mixBits(key ^ wrapCell(iz, pz * frequency)),
        x0,
        x1,
        y0,
        y1,
        tx,
        ty,
      );
      let value = low;
      if (tz !== 0) {
        const high = noisePlane(
          mixBits(key ^ wrapCell(iz + 1, pz * frequency)),
          x0,
          x1,
          y0,
          y1,
          tx,
          ty,
        );
        value += (high - low) * tz;
      }
      total += amplitude * value;
      weight += amplitude;
      amplitude *= gain;
      frequency *= 2;
      x *= 2;
      y *= 2;
      z *= 2;
    }
    return Math.max(0, Math.min(1, total / (4294967296 * weight)));
  };
}

// Closed-form integration of dv/dt = acceleration - drag * velocity.
function integrals(drag: number, t: number) {
  const x = drag * t;
  if (x < 0.0001) {
    return {
      d: Math.exp(-x),
      g: t * (1 - x / 2 + (x * x) / 6 - (x * x * x) / 24),
      h: t * t * (0.5 - x / 6 + (x * x) / 24 - (x * x * x) / 120),
    };
  }
  const g = -Math.expm1(-x) / drag;
  return { d: Math.exp(-x), g, h: (t - g) / drag };
}

export function particleField({ count, seed, spawn }: ParticleOptions) {
  assertFrameCount(count, "count", 1);
  if (count > 100000)
    throw new RangeError("A field supports at most 100000 particles");
  if (typeof seed !== "string" || !seed.length)
    throw new TypeError("Use a nonempty seed");
  const particles = Array.from({ length: count }, (_, index) => {
    const {
      startFrame = 0,
      lifeFrames,
      position = [0, 0],
      velocity = [0, 0],
      acceleration = [0, 0],
      drag = 0,
    } = spawn(index, (key) => randomChannel(seed, index, key));
    assertFrameCount(startFrame, "startFrame");
    assertFrameCount(lifeFrames, "lifeFrames", 1);
    assertFrameCount(startFrame + lifeFrames, "endFrame", 1);
    if (!Number.isFinite(drag) || drag < 0)
      throw new RangeError("Expected nonnegative finite drag");
    return {
      startFrame,
      lifeFrames,
      p: vector(position),
      v: vector(velocity),
      a: vector(acceleration),
      drag,
    };
  });
  function evaluate(
    index: number,
    globalFrame: number,
    dt: number,
  ): ParticleSample | undefined {
    const { startFrame, lifeFrames, p, v, a, drag } = particles[index]!;
    const frame = globalFrame - startFrame;
    if (frame < 0 || frame >= lifeFrames) return;
    const t = frame * dt;
    const { d, g, h } = integrals(drag, t);
    const position: Vector3 = [
      p[0] + g * v[0] + h * a[0],
      p[1] + g * v[1] + h * a[1],
      p[2] + g * v[2] + h * a[2],
    ];
    const velocity: Vector3 = [
      d * v[0] + g * a[0],
      d * v[1] + g * a[1],
      d * v[2] + g * a[2],
    ];
    finite("particle position", ...position);
    finite("particle velocity", ...velocity);
    return {
      index,
      frame,
      progress: lifeFrames === 1 ? 0 : frame / (lifeFrames - 1),
      ageSeconds: t,
      position,
      velocity,
    };
  }
  return {
    sample(time: FrameTime) {
      const dt = secondsPerFrame(time);
      const active: ParticleSample[] = [];
      for (let i = 0; i < count; i++) {
        const particle = evaluate(i, time.frame, dt);
        if (particle) active.push(particle);
      }
      return active;
    },
    at(index: number, time: FrameTime) {
      assertFrameCount(index, "particle index");
      if (index >= count)
        throw new RangeError("Particle index outside the field");
      return evaluate(index, time.frame, secondsPerFrame(time));
    },
  };
}

export interface CameraOptions {
  readonly width: number;
  readonly height: number;
  readonly eye: Vector3;
  readonly target?: Vector3;
  readonly up?: Vector3;
  /** Vertical field of view, in degrees. */
  readonly fov?: number;
  readonly near?: number;
  readonly far?: number;
}

export function cameraBasis({
  width,
  height,
  eye,
  target = [0, 0, 0],
  up = [0, 1, 0],
  fov = 45,
  near = 0.001,
  far = Number.MAX_VALUE,
}: CameraOptions) {
  finite("camera options", width, height, fov, near, far);
  if (
    !(width > 0 && height > 0 && fov > 0 && fov < 180 && near > 0 && far > near)
  )
    throw new RangeError(
      "Invalid camera dimensions, field of view or depth range",
    );
  const origin = finite3(eye);
  const forward = unit(
    relative(finite3(target), origin),
    "A camera needs a distinct target",
  );
  const right = unit(
    cross(forward, finite3(up)),
    "A camera needs a nonparallel up vector",
  );
  const vertical = unit(cross(right, forward));
  const focus = height / (2 * Math.tan((Math.PI * fov) / 360));
  return { origin, forward, right, vertical, focus, near, far, width, height };
}

export function perspectiveCamera(options: CameraOptions) {
  const { origin, forward, right, vertical, focus, near, far, width, height } =
    cameraBasis(options);
  return (point: Vector3) => {
    const rel = relative(finite3(point), origin);
    const depth = dot(rel, forward);
    if (depth < near || depth > far) return;
    const scale = focus / depth;
    return {
      x: width * 0.5 + scale * dot(rel, right),
      y: height * 0.5 - scale * dot(rel, vertical),
      depth,
      scale,
    };
  };
}
