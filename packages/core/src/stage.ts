import { assertFrameCount } from "./clock.js";
import { linearRgb } from "./color.js";
import { cameraBasis, type CameraOptions } from "./dynamics.js";
import type { Geometry } from "./geometry.js";
import { validateRect, type Rect } from "./layout.js";
import { cross, finite3, unit, type Vector3 } from "./math3.js";
import { fitVertices, meshBounds, sceneDepth } from "./stage-depth.js";
import { onDispose } from "./scene.js";
import {
  surfaceVertex,
  surfaceFragment,
  resolveVertex,
  resolveFragment,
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
  /** 0–1. Stretch specular highlights in the rotated U direction. */
  readonly anisotropy?: number;
  /** Radians from increasing U toward orthogonalized V. Across the machining lines. */
  readonly anisotropyRotation?: number;
  /** 0–1. Neutral dielectric layer on top of the base material. */
  readonly clearcoat?: number;
  /** Independent perceptual roughness of the coat, 0–1. Default 0.18. */
  readonly clearcoatRoughness?: number;
}
/** One byte per texel in increasing V, then U within a row. Sampled every render. */
export interface SurfaceMask {
  readonly width: number;
  readonly height: number;
  readonly values: Uint8Array;
  /** Applied to both axes. Default "repeat". */
  readonly wrap?: "repeat" | "clamp";
}

export interface SurfaceInlay {
  /** Black keeps the base, white selects the second finish. */
  readonly mask: SurfaceMask;
  /** Independent scalar material. Omit for relief in the original finish. */
  readonly material?: Material;
  /** mask UV = mesh UV * scale + offset. Default [1, 1]. */
  readonly scale?: readonly [number, number];
  readonly offset?: readonly [number, number];
  /** Signed height in world units for shallow bump shading. Try 0.002 for
   * a unit-sized object. Does not displace geometry or cast new shadows. */
  readonly relief?: number;
  /** 0–1 multiplier for coverage and relief, default 1. */
  readonly amount?: number;
}

export interface SurfaceObject {
  readonly geometry: Geometry;
  readonly material?: Material;
  /** Optional UV detail. Share up to 16 masks (4,194,304 texels total) per frame. */
  readonly inlay?: SurfaceInlay;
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
  /** 0–1024. Use hexadecimal sRGB for every stage color. */
  readonly intensity?: number;
  readonly color?: string;
  /** 0–1. */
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
/** A continuous studio strip around the reflection sphere. The highlight
 * follows the surface, unlike a stripe drawn in screen coordinates. */
export interface EnvironmentBand {
  /** Nonzero world axis. [0,1,0] makes a horizontal band in the environment. */
  readonly axis: Vector3;
  /** Signed height on the unit sphere, -1 to 1. Default 0. */
  readonly offset?: number;
  /** Half width at half power in sphere heights, 0.001 to 2. Try 0.05 for
   * a narrow highlight or 0.28 for a soft colored reflection. */
  readonly width: number;
  /** Opaque sRGB hex. Defaults to white. */
  readonly color?: string;
  /** Peak linear radiance, 0–1024. Default 1. */
  readonly intensity?: number;
}

export interface WorldFrame {
  readonly camera: Omit<CameraOptions, "width" | "height">;
  readonly objects: readonly SurfaceObject[];
  /** At most four. The first light casts shadows when shadow is enabled. */
  readonly lights?: readonly DirectionalLight[];
  /** At most four. Narrow cards can separate curved metal from its background. */
  readonly reflectors?: readonly ReflectionCard[];
  /** Up to eight broad or fine continuous reflections. Useful with curved
   * metal and clearcoat. They do not cast shadows. */
  readonly environmentBands?: readonly EnvironmentBand[];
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
  /** Tighten the camera's depth interval to the visible meshes each frame.
   * "camera" (default) uses the camera's original clipping planes. */
  readonly depthRange?: "camera" | "scene";
  /** Fixed grid density per axis. 1 keeps the standard framebuffer.
   * For 2–4, width × height × supersample² must fit 16,777,216 pixels. */
  readonly supersample?: 1 | 2 | 3 | 4;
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

function maskSize({ width, height, wrap }: Omit<SurfaceMask, "values">) {
  assertFrameCount(width, "mask.width", 1);
  assertFrameCount(height, "mask.height", 1);
  if (width > 2048 || height > 2048)
    throw new RangeError("Use a surface mask up to 2048 × 2048");
  if (wrap !== undefined && wrap !== "repeat" && wrap !== "clamp")
    throw new RangeError("Use repeat or clamp for mask.wrap");
  return width * height;
}

/** Rasterize a 0–1 function once at texel centers (1–2048 per side).
 * Reuse the result across objects and frames. Animate inlay.offset or amount. */
export function createSurfaceMask(
  options: Omit<SurfaceMask, "values"> & {
    readonly sample: (u: number, v: number, x: number, y: number) => number;
  },
): SurfaceMask {
  const { width, height, wrap = "repeat", sample } = options;
  const count = maskSize({ width, height, wrap });
  if (typeof sample !== "function")
    throw new TypeError("Expected a mask sample function");
  const values = new Uint8Array(count);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const value = sample((x + 0.5) / width, (y + 0.5) / height, x, y);
      if (!(value >= 0 && value <= 1 && Number.isFinite(value)))
        throw new RangeError(
          `Mask sample (${x}, ${y}) must be between 0 and 1`,
        );
      values[y * width + x] = Math.round(255 * value);
    }
  return { width, height, wrap, values };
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
  return {
    position: finite3(position),
    rotation: rotation(finite3(angles)),
    size,
    castShadow,
    receiveShadow,
    ...finishParameters(item.material),
    inlay:
      item.inlay === undefined
        ? undefined
        : inlayParameters(item.inlay, item.material),
  };
}

function inlayParameters(
  {
    mask,
    material,
    scale = [1, 1],
    offset = [0, 0],
    relief = 0,
    amount = 1,
  }: SurfaceInlay,
  base?: Material,
) {
  if (
    !mask ||
    !(mask.values instanceof Uint8Array) ||
    mask.values.length !== maskSize(mask)
  )
    throw new TypeError("Expected one Uint8Array byte per surface mask texel");
  for (const pair of [scale, offset]) {
    if (!Array.isArray(pair) || pair.length !== 2)
      throw new TypeError("Use two coordinates for inlay scale and offset");
    range(pair[0], -65536, 65536, "inlay UV");
    range(pair[1], -65536, 65536, "inlay UV");
  }
  return {
    mask,
    scale,
    offset,
    relief: range(relief, -1024, 1024, "inlay.relief"),
    amount: range(amount, 0, 1, "inlay.amount"),
    ...finishParameters(material ?? base),
  };
}

function finishParameters(material: Material = {}) {
  const {
    color = "#cccccc",
    endColor = color,
    metalness = 0,
    roughness = 0.44,
    iridescence = 0,
    emission = 0,
    anisotropy = 0,
    anisotropyRotation = 0,
    clearcoat = 0,
    clearcoatRoughness = 0.18,
  } = material;
  if (!Number.isFinite(anisotropyRotation))
    throw new RangeError("Use a finite anisotropyRotation in radians");
  return {
    start: linearRgb(color),
    end: linearRgb(endColor),
    properties: [
      range(metalness, 0, 1, "metalness"),
      range(roughness, 0, 1, "roughness"),
      range(iridescence, 0, 1, "iridescence"),
      range(emission, 0, 128, "emission"),
    ] as const,
    finish: [
      range(anisotropy, 0, 1, "anisotropy"),
      anisotropyRotation % (2 * Math.PI),
      range(clearcoat, 0, 1, "clearcoat"),
      range(clearcoatRoughness, 0, 1, "clearcoatRoughness"),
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
  const axes = geometry.tangents;
  if (axes !== undefined) {
    if (!(axes instanceof Float32Array) || axes.length !== count * 4)
      throw new TypeError("Expected four tangent components per vertex");
    for (let i = 0; i < axes.length; i += 4) {
      const x = axes[i]!,
        y = axes[i + 1]!,
        z = axes[i + 2]!,
        sign = axes[i + 3]!;
      const lengthSquared = x * x + y * y + z * z;
      if (sign === 0 && lengthSquared === 0) continue;
      if (Math.abs(sign) !== 1 || !(Math.abs(lengthSquared - 1) < 0.001))
        throw new RangeError(
          "Expected a unit tangent and handedness of 1 or -1, or four zeros",
        );
    }
  }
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

export interface StageFraming extends CameraOptions {
  /** Pixel rectangle within width × height. Defaults to the whole canvas. */
  readonly box?: Rect;
}

/** Fit selected transformed mesh vertices into a pixel box by translating
 * the camera. eye and target set the direction, not the distance. Use the
 * output dimensions before supersampling. Omit large backdrops and allow
 * room for glow and shadows. Fit several poses together for a locked shot.
 * Pass the result to stage.render({camera, objects}) or perspectiveCamera. */
export function fitStageCamera(
  objects: readonly SurfaceObject[],
  options: StageFraming,
): CameraOptions {
  if (!objects.length)
    throw new RangeError("Select at least one stage object to frame");
  const { width, height, box = { x: 0, y: 0, width, height } } = options;
  const view = cameraBasis(options);
  validateRect(box);
  if (
    box.x < 0 ||
    box.y < 0 ||
    box.x + box.width > width ||
    box.y + box.height > height
  )
    throw new RangeError("Keep the framing box inside the camera viewport");
  const seen = new Set<Geometry>();
  const draws = objects.map((item) => {
    if (!seen.has(item.geometry)) {
      validate(item.geometry);
      seen.add(item.geometry);
    }
    return { ...prepare(item), vertices: item.geometry.vertices };
  });
  const camera = {
    width,
    height,
    ...fitVertices(view, box, draws),
    up: view.vertical,
    fov: options.fov ?? 45,
    near: view.near,
    far: view.far,
  };
  cameraBasis(camera);
  return camera;
}

interface Upload {
  bounds?: ReturnType<typeof meshBounds>;
  tangentOffset?: number;
  vertexOffset: number;
  indexOffset: number;
  count: number;
}

function sampleTarget(
  gl: WebGL2RenderingContext,
  side: number,
  release: Array<() => void>,
) {
  const width = gl.drawingBufferWidth * side,
    height = gl.drawingBufferHeight * side;
  const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
  const limit = Math.min(
    Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE)),
  );
  if (
    width > Math.min(viewport[0]!, limit) ||
    height > Math.min(viewport[1]!, limit)
  )
    throw new RangeError(
      "Supersampled stage exceeds WebGL limits. Reduce supersample or dimensions.",
    );
  const pass = program(gl, resolveVertex, resolveFragment);
  release.push(pass.dispose);
  const image = gl.createTexture(),
    depth = gl.createRenderbuffer(),
    buffer = gl.createFramebuffer();
  release.push(() => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(buffer);
    gl.deleteRenderbuffer(depth);
    gl.deleteTexture(image);
  });
  if (!image || !depth || !buffer)
    throw new Error("Unable to allocate supersample target");
  gl.bindTexture(gl.TEXTURE_2D, image);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
  gl.framebufferTexture2D(
    gl.FRAMEBUFFER,
    gl.COLOR_ATTACHMENT0,
    gl.TEXTURE_2D,
    image,
    0,
  );
  gl.framebufferRenderbuffer(
    gl.FRAMEBUFFER,
    gl.DEPTH_ATTACHMENT,
    gl.RENDERBUFFER,
    depth,
  );
  const complete =
    gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.bindRenderbuffer(gl.RENDERBUFFER, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (!complete || gl.getError() !== gl.NO_ERROR)
    throw new Error(
      "Incomplete supersample target. Reduce supersample or dimensions.",
    );
  return {
    buffer,
    resolve() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.disable(gl.DEPTH_TEST);
      gl.bindTexture(gl.TEXTURE_2D, image);
      try {
        pass.bind();
        gl.uniform1i(pass.uniform("sourceMap"), 0);
        gl.uniform1i(pass.uniform("side"), side);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } finally {
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.enable(gl.DEPTH_TEST);
      }
    },
  };
}

// Texture unit 0 is shared by shadows and the supersample resolve. Keep
// one pool on unit 1, but no cross-frame cache of authored mask bytes.
function maskUploader(gl: WebGL2RenderingContext, release: Array<() => void>) {
  const pool: WebGLTexture[] = [];
  release.push(() => {
    for (const texture of pool) gl.deleteTexture(texture);
  });
  const plain: SurfaceMask = { width: 1, height: 1, values: new Uint8Array(1) };
  let idle = false;
  return (masks: Set<SurfaceMask>) => {
    // Keep a complete sampler even when this frame contains no inlay.
    if (!masks.size && idle) {
      gl.bindTexture(gl.TEXTURE_2D, pool[0]!);
      return;
    }
    idle = false;
    if (!masks.size) masks.add(plain);
    while (pool.length > masks.size) gl.deleteTexture(pool.pop()!);
    const uploaded = new Map<SurfaceMask, WebGLTexture>();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    try {
      for (const mask of masks) {
        const index = uploaded.size;
        let texture = pool[index];
        if (!texture) {
          texture = gl.createTexture() ?? undefined;
          if (!texture) throw new Error("Unable to allocate surface mask");
          pool.push(texture);
        }
        gl.bindTexture(gl.TEXTURE_2D, texture);
        const wrap = mask.wrap === "clamp" ? gl.CLAMP_TO_EDGE : gl.REPEAT;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_MIN_FILTER,
          gl.LINEAR_MIPMAP_LINEAR,
        );
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R8,
          mask.width,
          mask.height,
          0,
          gl.RED,
          gl.UNSIGNED_BYTE,
          mask.values,
        );
        gl.generateMipmap(gl.TEXTURE_2D);
        uploaded.set(mask, texture);
      }
    } finally {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }
    idle = masks.has(plain);
    return uploaded;
  };
}

function initialize(
  gl: WebGL2RenderingContext,
  shadowSize: number,
  side: number,
  fitDepth: boolean,
  release: Array<() => void>,
) {
  const lit = program(gl, surfaceVertex, surfaceFragment);
  release.push(lit.dispose);
  const uploadMasks = maskUploader(gl, release);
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
  const target = side > 1 ? sampleTarget(gl, side, release) : undefined;

  function upload(objects: readonly SurfaceObject[]) {
    // Reuse just two buffers. Identical meshes referenced by multiple
    // objects are uploaded once per frame, then drawn under each transform.
    const offsets = new Map<Geometry, Upload>();
    const directed = new Set<Geometry>();
    for (const { material, geometry, inlay } of objects)
      if (
        (material?.anisotropy || inlay?.material?.anisotropy) &&
        geometry.tangents
      )
        directed.add(geometry);
    let vertexBytes = 0,
      indexBytes = 0;
    const draws = objects.map((object) => {
      const { geometry } = object;
      let location = offsets.get(geometry);
      if (!location) {
        validate(geometry);
        location = {
          ...(fitDepth && { bounds: meshBounds(geometry.vertices) }),
          vertexOffset: vertexBytes,
          indexOffset: indexBytes,
          count: geometry.indices.length,
        };
        offsets.set(geometry, location);
        vertexBytes += geometry.vertices.byteLength;
        if (geometry.tangents && directed.has(geometry)) {
          location.tangentOffset = vertexBytes;
          vertexBytes += geometry.tangents.byteLength;
        }
        indexBytes += geometry.indices.byteLength;
      }
      return { ...prepare(object), ...location };
    });
    gl.bufferData(gl.ARRAY_BUFFER, vertexBytes, gl.STREAM_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexBytes, gl.STREAM_DRAW);
    for (const [
      geometry,
      { vertexOffset, indexOffset, tangentOffset },
    ] of offsets) {
      gl.bufferSubData(gl.ARRAY_BUFFER, vertexOffset, geometry.vertices);
      if (tangentOffset !== undefined)
        gl.bufferSubData(gl.ARRAY_BUFFER, tangentOffset, geometry.tangents!);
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
      environmentBands = [],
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
    if (!Array.isArray(environmentBands) || environmentBands.length > 8)
      throw new RangeError("Use at most eight environment bands");
    const bands = environmentBands.map(
      ({
        axis,
        offset = 0,
        width,
        color = "#ffffff",
        intensity = 1,
      }: EnvironmentBand) => {
        const strength = range(intensity, 0, 1024, "band intensity");
        return {
          axis: unit(finite3(axis), "Expected a nonzero environment band axis"),
          offset: range(offset, -1, 1, "band offset"),
          width: range(width, 0.001, 2, "band width"),
          power: linearRgb(color).map((v) => v * strength),
        };
      },
    );
    const cards = reflectors.map(reflector);
    const view = cameraBasis({ ...camera, width, height });
    const draws = upload(objects);
    const masks = new Set<SurfaceMask>();
    let texels = 0;
    for (const { inlay } of draws) {
      if (!inlay || masks.has(inlay.mask)) continue;
      masks.add(inlay.mask);
      texels += inlay.mask.values.length;
      if (masks.size > 16 || texels > 4194304)
        throw new RangeError(
          "Use at most 16 surface masks with 4,194,304 total texels per frame",
        );
    }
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
    const lightRight = unit(
      cross(key, Math.abs(key[1]) > 0.96 ? [1, 0, 0] : [0, 1, 0]),
    );
    const axes = new Float32Array([
      ...lightRight,
      ...cross(lightRight, key),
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

    function draw(pass: typeof lit, textures?: Map<SurfaceMask, WebGLTexture>) {
      const u = pass.uniform;
      gl.uniform3f(u("shadowOrigin"), ...center);
      gl.uniformMatrix3fv(u("shadowAxes"), false, axes);
      gl.uniform1f(u("shadowRadius"), radius);
      gl.disableVertexAttribArray(3);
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
          if (item.tangentOffset !== undefined) {
            gl.enableVertexAttribArray(3);
            gl.vertexAttribPointer(
              3,
              4,
              gl.FLOAT,
              false,
              16,
              item.tangentOffset,
            );
          } else gl.disableVertexAttribArray(3);
          gl.uniform1i(
            u("smoothAxes"),
            item.tangentOffset === undefined ? 0 : 1,
          );
          gl.uniform3f(u("startColor"), ...item.start);
          gl.uniform3f(u("endColor"), ...item.end);
          gl.uniform4f(u("properties"), ...item.properties);
          gl.uniform4f(u("finish"), ...item.finish);
          const detail = item.inlay;
          gl.uniform1f(u("inlayAmount"), detail?.amount ?? 0);
          if (detail && textures) {
            gl.bindTexture(gl.TEXTURE_2D, textures.get(detail.mask)!);
            gl.uniform4f(
              u("inlayTransform"),
              ...detail.scale,
              ...detail.offset,
            );
            gl.uniform1f(u("inlayRelief"), detail.relief);
            gl.uniform3f(u("inlayStart"), ...detail.start);
            gl.uniform3f(u("inlayEnd"), ...detail.end);
            gl.uniform4f(u("inlayProperties"), ...detail.properties);
            gl.uniform4f(u("inlayFinish"), ...detail.finish);
          }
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
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer ?? null);
    gl.viewport(0, 0, width * side, height * side);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    lit.bind();
    const u = lit.uniform;
    gl.uniform1i(u("depthMap"), 0);
    gl.uniform1f(u("spacing"), spacing);
    gl.uniform1i(u("bandCount"), bands.length);
    for (const [i, band] of bands.entries()) {
      gl.uniform4f(u("bandAxis[" + i + "]"), ...band.axis, band.offset);
      gl.uniform4fv(u("bandLight[" + i + "]"), [...band.power, band.width]);
    }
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
    const { focus } = view;
    const { near, far } = fitDepth ? sceneDepth(view, draws) : view;
    gl.uniform4f(
      u("projection"),
      (2 * focus) / width,
      (2 * focus) / height,
      (far + near) / (far - near),
      -2 * near * (far / (far - near)),
    );
    gl.uniform1i(u("inlayMask"), 1);
    gl.activeTexture(gl.TEXTURE1);
    try {
      draw(lit, uploadMasks(masks));
    } finally {
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
    }
    if (target) {
      gl.bindVertexArray(null);
      try {
        target.resolve();
      } finally {
        gl.bindVertexArray(vao);
      }
    }
    const code = gl.getError();
    if (code !== gl.NO_ERROR || gl.isContextLost())
      throw new Error("Stage WebGL draw failed: " + code);
  };
}

export function createStage({
  width,
  height,
  shadowSize = 1024,
  supersample = 1,
  depthRange = "camera",
}: StageOptions): Stage {
  assertFrameCount(width, "width", 1);
  assertFrameCount(height, "height", 1);
  assertFrameCount(shadowSize, "shadowSize", 32);
  if (depthRange !== "camera" && depthRange !== "scene")
    throw new RangeError("Expected camera or scene for depthRange");
  assertFrameCount(supersample, "supersample", 1);
  if (supersample > 4) throw new RangeError("Use supersample from 1 through 4");
  if (supersample > 1 && width * height * supersample ** 2 > 16_777_216)
    throw new RangeError(
      "Supersampled stage exceeds 16,777,216 pixels. Reduce supersample or dimensions.",
    );
  if (shadowSize > 4096) throw new RangeError("Use shadowSize up to 4096");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    depth: true,
    antialias: supersample === 1,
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
    const draw = initialize(
      gl,
      shadowSize,
      supersample,
      depthRange === "scene",
      release,
    );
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
