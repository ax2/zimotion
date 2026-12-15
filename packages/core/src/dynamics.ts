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
  let x = frameRandom(index, seed.length + ":" + seed + channel) * 4294967296;
  // Decorrelate similar channel names without consuming mutable generator state.
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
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
