import { assertFrameCount } from "./clock.js";
import { linearRgb } from "./color.js";
import { cameraBasis, type CameraOptions } from "./dynamics.js";
import type { Geometry } from "./geometry.js";
import { cross, finite3, unit, type Vector3 } from "./math3.js";
import { onDispose } from "./scene.js";
import {
  surfaceVertex,
  surfaceFragment,
  depthVertex,
  depthFragment,
} from "./stage-shaders.js";

export interface Material {
  readonly color?: string;
  /** Optional second color at u=1 on the surface. */
  readonly endColor?: string;
  readonly metalness?: number;
  readonly roughness?: number;
  readonly iridescence?: number;
  readonly emission?: number;
}
export interface SurfaceObject {
  readonly geometry: Geometry;
  readonly material?: Material;
  readonly position?: Vector3;
  /** XYZ Euler angles in radians, applied in X, Y, Z order. */
  readonly rotation?: Vector3;
  readonly scale?: number | Vector3;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
}
export interface DirectionalLight {
  /** Unit direction from the surface toward the emitter. */
  readonly direction: Vector3;
  readonly intensity?: number;
  readonly color?: string;
  readonly spread?: number;
}
export interface ReflectionCard {
  /** Toward the middle of this virtual studio reflector, in world space. */
  readonly direction: Vector3;
  /** Half-width and half-height on a plane at unit distance. */
  readonly size: readonly [number, number];
  /** Rotation of the long/short axes about direction, in radians. */
  readonly rotation?: number;
  readonly color?: string;
  readonly intensity?: number;
}
export interface WorldFrame {
  readonly camera: Omit<CameraOptions, "width" | "height">;
  readonly objects: readonly SurfaceObject[];
  readonly lights?: readonly DirectionalLight[];
  readonly reflectors?: readonly ReflectionCard[];
  readonly sky?: string;
  readonly ground?: string;
  /** Exposure in stops. */
  readonly exposure?: number;
  /** Orthographic shadow volume for light zero, in scene units. */
  readonly shadow?:
    | false
    | {
        readonly radius: number;
        readonly center?: Vector3;
        /** Shadow filter tap spacing in texels, 0 through 2. */
        readonly softness?: number;
      };
}
export interface StageOptions {
  readonly width: number;
  readonly height: number;
  readonly shadowSize?: number;
}
export interface Stage {
  render(frame: WorldFrame): HTMLCanvasElement;
  dispose(): void;
}

const standardLights: readonly DirectionalLight[] = [
  { direction: [-1, 1.5, 1], color: "#fff0d8", intensity: 3, spread: 0.12 },
  {
    direction: [1, 0.75, -1.1],
    color: "#bbcfff",
    intensity: 3.8,
    spread: 0.08,
  },
  {
    direction: [0.75, -0.35, 1],
    color: "#e0eeff",
    intensity: 0.75,
    spread: 0.25,
  },
];

function range(value: number, low: number, high: number, name: string) {
  if (!Number.isFinite(value) || value < low || value > high)
    throw new RangeError(name + " must be between " + low + " and " + high);
  return value;
}

function rotation([x, y, z]: Vector3) {
  const cx = Math.cos(x),
    sx = Math.sin(x),
    cy = Math.cos(y),
    sy = Math.sin(y),
    cz = Math.cos(z),
    sz = Math.sin(z);
  return new Float32Array([
    cy * cz,
    cy * sz,
    -sy,
    sx * sy * cz - cx * sz,
    sx * sy * sz + cx * cz,
    sx * cy,
    cx * sy * cz + sx * sz,
    cx * sy * sz - sx * cz,
    cx * cy,
  ]);
}

function reflector({
  direction,
  size,
  rotation = 0,
  color = "#ffffff",
  intensity = 1,
}: ReflectionCard) {
  const toward = unit(
    finite3(direction),
    "Expected a nonzero reflector direction",
  );
  const base = unit(
    cross(Math.abs(toward[1]) > 0.96 ? [1, 0, 0] : [0, 1, 0], toward),
  );
  const vertical = cross(toward, base);
  if (!Number.isFinite(rotation))
    throw new RangeError("Use a finite reflector rotation");
  const c = Math.cos(rotation),
    s = Math.sin(rotation);
  const right: Vector3 = [
    base[0] * c + vertical[0] * s,
    base[1] * c + vertical[1] * s,
    base[2] * c + vertical[2] * s,
  ];
  const up = cross(toward, right);
  const width = range(size[0], 0.0001, 128, "reflector half-width");
  const height = range(size[1], 0.0001, 128, "reflector half-height");
  const power = linearRgb(color).map(
    (v) => v * range(intensity, 0, 1024, "intensity"),
  );
  return { toward, right, up, width, height, power };
}

function prepare(item: SurfaceObject) {
  const {
    position = [0, 0, 0],
    rotation: angles = [0, 0, 0],
    scale = 1,
    castShadow = true,
    receiveShadow = true,
  } = item;
  const size =
    typeof scale === "number"
      ? ([scale, scale, scale] as const)
      : finite3(scale);
  if (!size.every((n) => n > 0 && Number.isFinite(n)))
    throw new RangeError("Use positive finite object scales");
  const {
    color = "#cccccc",
    endColor = color,
    metalness = 0,
    roughness = 0.44,
    iridescence = 0,
    emission = 0,
  } = item.material ?? {};
  return {
    position: finite3(position),
    rotation: rotation(finite3(angles)),
    size,
    castShadow,
    receiveShadow,
    start: linearRgb(color),
    end: linearRgb(endColor),
    properties: [
      range(metalness, 0, 1, "metalness"),
      range(roughness, 0, 1, "roughness"),
      range(iridescence, 0, 1, "iridescence"),
      range(emission, 0, 128, "emission"),
    ] as const,
  };
}

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const handle = gl.createProgram();
  if (!handle) throw new Error("Unable to allocate WebGL program");
  try {
    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) throw new Error("Unable to allocate WebGL shader");
      try {
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
          throw new Error("Stage shader: " + gl.getShaderInfoLog(shader));
        gl.attachShader(handle, shader);
      } finally {
        gl.deleteShader(shader);
      }
    }
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS))
      throw new Error("Stage program: " + gl.getProgramInfoLog(handle));
  } catch (error) {
    gl.deleteProgram(handle);
    throw error;
  }
  const uniforms = new Map<string, WebGLUniformLocation>();
  return {
    bind() {
      gl.useProgram(handle);
    },
    uniform(name: string) {
      const cached = uniforms.get(name);
      if (cached) return cached;
      const location = gl.getUniformLocation(handle, name);
      if (!location) throw new Error("Stage shader has no uniform " + name);
      uniforms.set(name, location);
      return location;
    },
    dispose() {
      gl.deleteProgram(handle);
    },
  };
}

function validate(geometry: Geometry) {
  const { indices, vertices } = geometry;
  const count = vertices.length / 8;
  if (
    !(vertices instanceof Float32Array) ||
    !(indices instanceof Uint32Array) ||
    !Number.isInteger(count) ||
    !count ||
    !indices.length ||
    indices.length % 3
  )
    throw new TypeError(
      "Expected indexed triangles with position, normal and UV",
    );
  for (let k = 0; k < indices.length; k++)
    if (indices[k]! >= count)
      throw new RangeError("Geometry index outside the vertex buffer");
  for (let k = 0; k < vertices.length; k += 8) {
    for (let j = k; j < k + 8; j++)
      if (!Number.isFinite(vertices[j]))
        throw new RangeError("Nonfinite vertex data");
    if (!vertices[k + 3] && !vertices[k + 4] && !vertices[k + 5])
      throw new RangeError("Zero vertex normal");
  }
}

interface Upload {
  vertexOffset: number;
  indexOffset: number;
  count: number;
}

function initialize(
  gl: WebGL2RenderingContext,
  shadowSize: number,
  release: Array<() => void>,
) {
  const lit = program(gl, surfaceVertex, surfaceFragment);
  release.push(lit.dispose);
  const depth = program(gl, depthVertex, depthFragment);
  release.push(depth.dispose);
  const vertices = gl.createBuffer(),
    indices = gl.createBuffer();
  const map = gl.createTexture(),
    fbo = gl.createFramebuffer();
  const vao = gl.createVertexArray();
  release.push(() => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    gl.useProgram(null);
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(vertices);
    gl.deleteBuffer(indices);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(map);
  });
  if (!vertices || !indices || !fbo || !map || !vao)
    throw new Error("Unable to allocate stage buffers");
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.enableVertexAttribArray(2);
  gl.bindTexture(gl.TEXTURE_2D, map);
  gl.texStorage2D(
    gl.TEXTURE_2D,
    1,
    gl.DEPTH_COMPONENT24,
    shadowSize,
    shadowSize,
  );
  for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, axis, gl.CLAMP_TO_EDGE);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_COMPARE_MODE,
    gl.COMPARE_REF_TO_TEXTURE,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.DEPTH_ATTACHMENT,
    gl.TEXTURE_2D,
    map,
    0,
  );
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
    throw new Error("Incomplete stage shadow buffer");
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.DITHER);
  gl.clearColor(0, 0, 0, 0);

  function upload(objects: readonly SurfaceObject[]) {
    // Reuse just two buffers. Identical meshes referenced by multiple
    // objects are uploaded once per frame, then drawn under each transform.
    const offsets = new Map<Geometry, Upload>();
    let vertexBytes = 0,
      indexBytes = 0;
    const draws = objects.map((object) => {
      const { geometry } = object;
      let location = offsets.get(geometry);
      if (!location) {
        validate(geometry);
        location = {
          vertexOffset: vertexBytes,
          indexOffset: indexBytes,
          count: geometry.indices.length,
        };
        offsets.set(geometry, location);
        vertexBytes += geometry.vertices.byteLength;
        indexBytes += geometry.indices.byteLength;
      }
      return { ...prepare(object), ...location };
    });
    gl.bufferData(gl.ARRAY_BUFFER, vertexBytes, gl.STREAM_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexBytes, gl.STREAM_DRAW);
    for (const [geometry, { vertexOffset, indexOffset }] of offsets) {
      gl.bufferSubData(gl.ARRAY_BUFFER, vertexOffset, geometry.vertices);
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, indexOffset, geometry.indices);
    }
    return draws;
  }

  return (world: WorldFrame) => {
    const {
      camera,
      objects,
      lights = standardLights,
      reflectors = [],
      shadow = false,
      sky = "#727e92",
      ground = "#23202c",
      exposure = 0,
    } = world;
    const width = gl.drawingBufferWidth,
      height = gl.drawingBufferHeight;
    if (gl.isContextLost()) throw new Error("Stage WebGL context lost");
    if (lights.length > 4)
      throw new RangeError("Use at most four directional lights");
    if (reflectors.length > 4)
      throw new RangeError("Use at most four reflection cards");
    const cards = reflectors.map(reflector);
    const view = cameraBasis({ ...camera, width, height });
    const draws = upload(objects);
    const lamps = lights.map(
      ({ direction, color = "#ffffff", intensity = 1, spread = 0.08 }) => {
        const toward = unit(
          finite3(direction),
          "Expected a nonzero light direction",
        );
        const power = linearRgb(color).map(
          (value) => value * range(intensity, 0, 1024, "intensity"),
        );
        return { toward, power, spread: range(spread, 0, 1, "spread") };
      },
    );
    const key = lamps[0]?.toward ?? [0, 0, 1];
    const side = unit(
      cross(key, Math.abs(key[1]) > 0.96 ? [1, 0, 0] : [0, 1, 0]),
    );
    const axes = new Float32Array([
      ...side,
      ...cross(side, key),
      -key[0],
      -key[1],
      -key[2],
    ]);
    const center = shadow
      ? finite3(shadow.center ?? camera.target ?? [0, 0, 0])
      : ([0, 0, 0] as const);
    const radius = shadow ? shadow.radius : 1;
    if (!(radius > 0 && Number.isFinite(radius)))
      throw new RangeError("Use a positive shadow radius");
    const spacing = shadow
      ? range(shadow.softness ?? 1.15, 0, 2, "shadow softness")
      : 0;
    const cast = !!(shadow && lamps.length);

    function draw(pass: typeof lit) {
      const u = pass.uniform;
      gl.uniform3f(u("shadowOrigin"), ...center);
      gl.uniformMatrix3fv(u("shadowAxes"), false, axes);
      gl.uniform1f(u("shadowRadius"), radius);
      for (const item of draws) {
        if (pass === depth && !item.castShadow) continue;
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, item.vertexOffset);
        gl.vertexAttribPointer(
          1,
          3,
          gl.FLOAT,
          false,
          32,
          item.vertexOffset + 12,
        );
        gl.vertexAttribPointer(
          2,
          2,
          gl.FLOAT,
          false,
          32,
          item.vertexOffset + 24,
        );
        gl.uniformMatrix3fv(u("rotation"), false, item.rotation);
        gl.uniform3f(u("size3"), ...item.size);
        gl.uniform3f(u("offset"), ...item.position);
        if (pass === lit) {
          gl.uniform3f(u("startColor"), ...item.start);
          gl.uniform3f(u("endColor"), ...item.end);
          gl.uniform4f(u("properties"), ...item.properties);
          gl.uniform1i(u("shadows"), cast && item.receiveShadow ? 1 : 0);
        }
        gl.drawElements(
          gl.TRIANGLES,
          item.count,
          gl.UNSIGNED_INT,
          item.indexOffset,
        );
      }
    }

    if (cast) {
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, shadowSize, shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      depth.bind();
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      try {
        draw(depth);
      } finally {
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, map);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    lit.bind();
    const u = lit.uniform;
    gl.uniform1i(u("depthMap"), 0);
    gl.uniform1f(u("spacing"), spacing);
    gl.uniform1i(u("cardCount"), cards.length);
    for (const [i, card] of cards.entries()) {
      gl.uniform3f(u("cardDirection[" + i + "]"), ...card.toward);
      gl.uniform4f(u("cardRight[" + i + "]"), ...card.right, card.width);
      gl.uniform4f(u("cardUp[" + i + "]"), ...card.up, card.height);
      gl.uniform3fv(u("cardPower[" + i + "]"), card.power);
    }
    gl.uniform1i(u("lampCount"), lamps.length);
    for (const [i, lamp] of lamps.entries()) {
      gl.uniform4f(u("directions[" + i + "]"), ...lamp.toward, lamp.spread);
      gl.uniform3fv(u("power[" + i + "]"), lamp.power);
    }
    gl.uniform3f(u("sky"), ...linearRgb(sky));
    gl.uniform3f(u("ground"), ...linearRgb(ground));
    gl.uniform1f(u("exposure"), 2 ** range(exposure, -10, 10, "exposure"));
    gl.uniform3f(u("eye"), ...view.origin);
    gl.uniformMatrix3fv(
      u("cameraAxes"),
      false,
      new Float32Array([...view.right, ...view.vertical, ...view.forward]),
    );
    const { near, far, focus } = view;
    gl.uniform4f(
      u("projection"),
      (2 * focus) / width,
      (2 * focus) / height,
      (far + near) / (far - near),
      -2 * near * (far / (far - near)),
    );
    draw(lit);
    const code = gl.getError();
    if (code !== gl.NO_ERROR || gl.isContextLost())
      throw new Error("Stage WebGL draw failed: " + code);
  };
}

export function createStage({
  width,
  height,
  shadowSize = 1024,
}: StageOptions): Stage {
  assertFrameCount(width, "width", 1);
  assertFrameCount(height, "height", 1);
  assertFrameCount(shadowSize, "shadowSize", 32);
  if (shadowSize > 4096) throw new RangeError("Use shadowSize up to 4096");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    depth: true,
    antialias: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error("createStage needs WebGL2 in the renderer");
  const release: Array<() => void> = [];
  let disposed = false;
  function dispose() {
    if (disposed) return;
    disposed = true;
    try {
      for (const free of release.reverse()) free();
    } finally {
      release.length = 0;
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    }
  }
  try {
    if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height)
      throw new RangeError("Stage exceeds WebGL drawing buffer size");
    const draw = initialize(gl, shadowSize, release);
    if (typeof window.zimotion?.onDispose === "function")
      release.push(onDispose(dispose));
    return {
      render(world) {
        if (disposed) throw new Error("Stage has been disposed");
        draw(world);
        return canvas;
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
