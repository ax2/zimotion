import { frameRandom } from "./clock.js";
import { validateRect, type Rect } from "./layout.js";
import { srgbToLinear, linearToSrgb } from "./color.js";

export interface LightStreak {
  /** Clockwise radians in the final canvas. 0 is horizontal. */
  readonly angle: number;
  /** Distance in output pixels after which the light falls by half, 1..8192. */
  readonly halfLength: number;
  /** Linear gain along this axis, 0..8. Zero disables it. */
  readonly strength: number;
  /** Linear channel multipliers in [0,1], white by default. */
  readonly tint?: readonly [number, number, number];
}

export interface StreakOptions {
  /** Linear luminance cutoff. Highlights fade in over the next 0.25. */
  readonly threshold?: number;
  /** One to four independent axes. Each extends in both directions. */
  readonly axes: readonly LightStreak[];
  /** In canvas pixels, omit these areas both as sources and as destinations.
   * Optional outward feather. Other effects such as bloom remain unchanged. */
  readonly protect?: readonly (Rect & { readonly feather?: number })[];
}

export interface LightOptions {
  /** Directional light from bright pixels, independent of bloom. */
  readonly streaks?: StreakOptions;
  /** Screen-blended light scattering, zero disables the pyramid. */
  readonly bloom?: number;
  /** Bright pass threshold, in linear RGB before exposure. */
  readonly threshold?: number;
  readonly levels?: number;
  /** Exposure offset in stops. */
  readonly exposure?: number;
  readonly saturation?: number;
  readonly vignette?: number;
  /** Monochrome noise, in sRGB units. Pass a frame-specific seed for moving grain. */
  readonly grain?: number;
  readonly seed?: string;
}
export interface PixelBuffer {
  readonly data: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}
interface LightLevel {
  width: number;
  height: number;
  values: Float32Array;
}

const fromByte = Float32Array.from({ length: 256 }, (_, i) =>
  srgbToLinear(i / 255),
);
const toByte = Float32Array.from(
  { length: 16385 },
  (_, i) => linearToSrgb(i / 16384) * 255,
);
const unit = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const encode = (value: number) => toByte[Math.round(unit(value) * 16384)]!;
function level(width: number, height: number): LightLevel {
  const w = Math.ceil(width / 2),
    h = Math.ceil(height / 2);
  return { width: w, height: h, values: new Float32Array(w * h * 3) };
}

// The first half-resolution layer averages premultiplied linear light.
// A smooth shoulder keeps a moving highlight from blinking at the cutoff.
function bright({ width, height, data }: PixelBuffer, threshold: number) {
  const out = level(width, height);
  const knee = Math.min(0.15, threshold * 0.5);
  for (let y = 0; y < height; y++) {
    const row = (y >> 1) * out.width;
    const dy = (y | 1) >= height ? 1 : 0.5;
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4,
        alpha = data[src + 3]!;
      if (!alpha) continue;
      const r = fromByte[data[src]!]!,
        g = fromByte[data[src + 1]!]!,
        b = fromByte[data[src + 2]!]!;
      const peak = Math.max(r, g, b);
      if (peak <= threshold - knee) continue;
      const d = peak - threshold;
      const selected = d >= knee ? d : (d + knee) ** 2 / (4 * knee);
      const weight =
        (selected / peak) * (alpha / 255) * dy * ((x | 1) >= width ? 1 : 0.5);
      const dst = (row + (x >> 1)) * 3;
      out.values[dst] = out.values[dst]! + r * weight;
      out.values[dst + 1] = out.values[dst + 1]! + g * weight;
      out.values[dst + 2] = out.values[dst + 2]! + b * weight;
    }
  }
  return out;
}

function reduce(input: LightLevel) {
  const { width, height, values } = input,
    out = level(width, height);
  for (let y = 0; y < out.height; y++) {
    const y0 = 2 * y * width * 3,
      y1 = Math.min(height - 1, y * 2 + 1) * width * 3;
    for (let x = 0; x < out.width; x++) {
      const x0 = 2 * x * 3,
        x1 = Math.min(width - 1, x * 2 + 1) * 3;
      const dst = (y * out.width + x) * 3;
      for (let c = 0; c < 3; c++)
        out.values[dst + c] =
          0.25 *
          (values[y0 + x0 + c]! +
            values[y0 + x1 + c]! +
            values[y1 + x0 + c]! +
            values[y1 + x1 + c]!);
    }
  }
  return out;
}

// Reconstruct at target pixel centers with a separable tent. Contributions
// from small and large radii share a normalized weight, including at edges.
function reconstruct(coarse: LightLevel, fine: LightLevel) {
  const { width, height, values } = fine;
  const src = coarse.values;
  for (let y = 0; y < height; y++) {
    const v = Math.max(0, ((y + 0.5) * coarse.height) / height - 0.5);
    const fy = v - Math.floor(v),
      row = Math.floor(v) * coarse.width * 3;
    const next =
      Math.min(Math.floor(v) + 1, coarse.height - 1) * coarse.width * 3;
    for (let x = 0; x < width; x++) {
      const u = Math.max(0, ((x + 0.5) * coarse.width) / width - 0.5);
      const fx = u - Math.floor(u),
        left = Math.floor(u) * 3,
        right = Math.min(Math.floor(u) + 1, coarse.width - 1) * 3;
      const dst = (y * width + x) * 3;
      for (let c = 0; c < 3; c++) {
        const top =
          src[row + left + c]! * (1 - fx) + src[row + right + c]! * fx;
        const bottom =
          src[next + left + c]! * (1 - fx) + src[next + right + c]! * fx;
        values[dst + c] =
          0.35 * values[dst + c]! + 0.65 * (top * (1 - fy) + bottom * fy);
      }
    }
  }
}

function pyramid(pixels: PixelBuffer, threshold: number, levels: number) {
  const first = bright(pixels, threshold);
  const stack = [first];
  let last = first;
  while (stack.length < levels && (last.width > 1 || last.height > 1)) {
    last = reduce(last);
    stack.push(last);
  }
  for (let i = stack.length - 1; i > 0; i--)
    reconstruct(stack[i]!, stack[i - 1]!);
  return first;
}

function range(value: number, min: number, max: number, name: string) {
  if (!Number.isFinite(value) || value < min || value > max)
    throw new RangeError(name + " must be between " + min + " and " + max);
}

function streakMask(
  { width, height }: PixelBuffer,
  protect: StreakOptions["protect"],
) {
  if (protect === undefined) return;
  if (!Array.isArray(protect) || protect.length > 8)
    throw new RangeError("Expected up to eight streak protection rectangles");
  if (!protect.length) return;
  const mask = new Float32Array(width * height).fill(1);
  for (const box of protect) {
    if (!box || typeof box !== "object")
      throw new TypeError("Expected a streak protection rectangle");
    validateRect(box);
    const { x, y, feather = 0 } = box;
    range(feather, 0, 8192, "streak feather");
    const right = x + box.width,
      bottom = y + box.height;
    const left = Math.max(0, Math.ceil(x - feather - 0.5));
    const end = Math.min(width, Math.ceil(right + feather - 0.5));
    const top = Math.max(0, Math.ceil(y - feather - 0.5));
    const last = Math.min(height, Math.ceil(bottom + feather - 0.5));
    for (let j = top; j < last; j++) {
      const dy = Math.max(y - j - 0.5, j + 0.5 - bottom, 0);
      for (let i = left; i < end; i++) {
        const dx = Math.max(x - i - 0.5, i + 0.5 - right, 0);
        const t = feather ? unit(Math.sqrt(dx * dx + dy * dy) / feather) : 0;
        const index = j * width + i;
        mask[index] = Math.min(mask[index]!, t * t * (3 - 2 * t));
      }
    }
  }
  return mask;
}

// Distribute each selected pixel to neighbouring half-resolution sample
// centres. A moving point should cross cell boundaries gradually.
function highlights(
  { width, height, data }: PixelBuffer,
  threshold: number,
  mask: Float32Array | undefined,
) {
  const out = level(width, height);
  const sx = out.width / width,
    sy = out.height / height;
  let lit = false;
  const weights = (sx * sy) / 255;
  const values = out.values;
  const add = (i: number, r: number, g: number, b: number, a: number) => {
    values[i] = values[i]! + r * a;
    values[i + 1] = values[i + 1]! + g * a;
    values[i + 2] = values[i + 2]! + b * a;
  };
  for (let y = 0; y < height; y++) {
    const v = Math.max(0, (y + 0.5) * sy - 0.5);
    const fy = v - Math.floor(v),
      top = Math.floor(v) * out.width;
    const bottom = Math.min(top + out.width, (out.height - 1) * out.width);
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4,
        alpha = data[i + 3]!;
      if (!alpha) continue;
      const r = fromByte[data[i]!]!,
        g = fromByte[data[i + 1]!]!,
        b = fromByte[data[i + 2]!]!;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luma <= threshold) continue;
      const t = unit((luma - threshold) * 4);
      const a =
        t * t * (3 - 2 * t) * alpha * weights * (mask?.[y * width + x] ?? 1);
      if (!a) continue;
      lit = true;
      const u = Math.max(0, (x + 0.5) * sx - 0.5);
      const left = Math.floor(u),
        right = Math.min(left + 1, out.width - 1),
        fx = u - left;
      add((top + left) * 3, r, g, b, a * (1 - fx) * (1 - fy));
      add((top + right) * 3, r, g, b, a * fx * (1 - fy));
      add((bottom + left) * 3, r, g, b, a * (1 - fx) * fy);
      add((bottom + right) * 3, r, g, b, a * fx * fy);
    }
  }
  return lit ? out : undefined;
}

// Trace parallel lines in sheared coordinates. Each scan keeps one running
// sum per intercept. Interpolate into and out of this fixed grid instead of
// repeatedly blurring the previous column. Two sweeps yield a symmetric
// exponential kernel with unit sum, independent of the requested reach.
function traceStreak(
  input: LightLevel,
  output: LightLevel,
  pixels: PixelBuffer,
  axis: LightStreak,
) {
  const { width, height, values } = input;
  const dx = (Math.cos(axis.angle) * width) / pixels.width;
  const dy = (Math.sin(axis.angle) * height) / pixels.height;
  const across = Math.abs(dx) >= Math.abs(dy);
  const steps = across ? width : height,
    span = across ? height : width;
  const stepStride = across ? 3 : 3 * width,
    spanStride = across ? 3 * width : 3;
  const slope = across ? dy / dx : dx / dy;
  const decay =
    2 ** (-1 / (Math.max(Math.abs(dx), Math.abs(dy)) * axis.halfLength));
  const weight = ((1 - decay) / (1 + decay)) * axis.strength;
  const dst = output.values;
  const line = new Float32Array((width + height + 2) * 3);
  const center = (steps - 1) * 0.5;
  for (const direction of [1, -1]) {
    line.fill(0);
    const direct = direction === 1 ? 1 : 0;
    for (let k = 0; k < steps; k++) {
      const step = direction === 1 ? k : steps - 1 - k;
      const offset = center - (step - center) * slope;
      const first = Math.floor(offset);
      const b = offset - first,
        a = 1 - b;
      for (let channel = 0; channel < 3; channel++) {
        const gain = weight * (axis.tint?.[channel] ?? 1);
        if (!gain) continue;
        let j = first * 3 + channel,
          i = step * stepStride + channel,
          prev = 0;
        for (let n = 0; n < span; n++, j += 3, i += spanStride) {
          const now = values[i]!;
          const sum = line[j]! * decay;
          dst[i] =
            dst[i]! +
            gain * (sum * a + line[j + 3]! * decay * b + direct * now);
          line[j] = sum + prev * b + now * a;
          prev = now;
        }
        line[j] = line[j]! * decay + prev * b;
      }
    }
  }
}

function streakLayer(pixels: PixelBuffer, options: StreakOptions) {
  if (
    !options ||
    !Array.isArray(options.axes) ||
    !options.axes.length ||
    options.axes.length > 4
  )
    throw new RangeError("Expected 1 to 4 streak axes");
  const { threshold = 0.55, axes } = options;
  range(threshold, 0, 1, "streak threshold");
  for (const axis of axes) {
    if (!axis || !Number.isFinite(axis.angle))
      throw new TypeError("Expected a finite streak angle");
    range(axis.halfLength, 1, 8192, "streak halfLength");
    range(axis.strength, 0, 8, "streak strength");
    const { tint } = axis;
    if (tint !== undefined) {
      if (!Array.isArray(tint) || tint.length !== 3)
        throw new TypeError("Expected three linear streak tint channels");
      for (const value of tint) range(value, 0, 1, "streak tint");
    }
  }
  const mask = streakMask(pixels, options.protect);
  if (!axes.some((axis) => axis.strength)) return;
  const source = highlights(pixels, threshold, mask);
  if (!source) return;
  const result = level(pixels.width, pixels.height);
  for (const axis of axes)
    if (axis.strength) traceStreak(source, result, pixels, axis);
  return { result, mask };
}

export function gradePixels(
  pixels: PixelBuffer,
  {
    bloom = 0,
    streaks,
    threshold = 0.55,
    levels = 6,
    exposure = 0,
    saturation = 1,
    vignette = 0,
    grain = 0,
    seed = "zimotion",
  }: LightOptions = {},
) {
  const { width, height, data } = pixels;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    !(data instanceof Uint8ClampedArray) ||
    data.length !== width * height * 4
  )
    throw new RangeError("Expected tightly packed RGBA8 pixels");
  range(bloom, 0, 8, "bloom");
  range(threshold, 0, 1, "threshold");
  range(levels, 1, 10, "levels");
  if (!Number.isInteger(levels))
    throw new RangeError("levels must be an integer");
  range(exposure, -10, 10, "exposure");
  range(saturation, 0, 4, "saturation");
  range(vignette, 0, 1, "vignette");
  range(grain, 0, 1, "grain");
  if (typeof seed !== "string" || !seed.length)
    throw new TypeError("Expected a grain seed");
  const rays = streaks === undefined ? undefined : streakLayer(pixels, streaks);
  if (!bloom && !rays && !exposure && saturation === 1 && !vignette && !grain)
    return;

  const glow = bloom ? pyramid(pixels, threshold, levels) : undefined;
  // Both layers share sample positions. Mask after upsampling so protected
  // edges remain exact and existing bloom passes through unchanged.
  const layers: {
    light: Float32Array;
    scale: number;
    mask?: Float32Array | undefined;
  }[] = [];
  if (glow) layers.push({ light: glow.values, scale: bloom });
  if (rays)
    layers.push({ light: rays.result.values, scale: 1, mask: rays.mask });
  const w = glow?.width ?? rays?.result.width ?? 0,
    h = glow?.height ?? rays?.result.height ?? 0;
  const gain = 2 ** exposure;
  const columns = new Int32Array(width * 2);
  const weights = new Float64Array(width);
  const radius = new Float64Array(width);
  for (let x = 0; x < width; x++) {
    const u = Math.max(0, ((x + 0.5) * w) / width - 0.5),
      ix = Math.floor(u);
    columns[x * 2] = ix * 3;
    columns[x * 2 + 1] = Math.min(ix + 1, w - 1) * 3;
    weights[x] = u - ix;
    const nx = ((x + 0.5) * 2) / width - 1;
    radius[x] = 0.5 * nx * nx;
  }
  let bits = (frameRandom(0, seed) * 4294967296) | 0;
  if (bits === 0) bits = 1;
  const noise = () => {
    bits ^= bits << 13;
    bits ^= bits >>> 17;
    bits ^= bits << 5;
    return (bits >>> 0) / 4294967296;
  };
  for (let y = 0; y < height; y++) {
    const ny = ((y + 0.5) * 2) / height - 1;
    const v = Math.max(0, ((y + 0.5) * h) / height - 0.5),
      fy = v - Math.floor(v);
    const top = Math.floor(v) * w * 3,
      bottom = Math.min(Math.floor(v) + 1, h - 1) * w * 3;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const alpha = data[i + 3]! / 255;
      const falloff = radius[x]! + 0.5 * ny * ny;
      const factor =
        gain * (1 - vignette * falloff * falloff * (3 - 2 * falloff));
      const r = fromByte[data[i]!]!,
        g = fromByte[data[i + 1]!]!,
        b = fromByte[data[i + 2]!]!;
      let red = 0,
        green = 0,
        blue = 0;
      if (layers.length) {
        const fx = weights[x]!;
        const left = columns[x * 2]!,
          right = columns[x * 2 + 1]!;
        const tl = top + left,
          tr = top + right,
          bl = bottom + left,
          br = bottom + right;
        for (let pass = 0; pass < layers.length; pass++) {
          const layer = layers[pass]!;
          const light = layer.light;
          const scale =
            layer.scale * factor * (layer.mask?.[y * width + x] ?? 1);
          if (!scale) continue;
          const a = (1 - fx) * (1 - fy) * scale,
            d = fx * (1 - fy) * scale,
            e = (1 - fx) * fy * scale,
            f = fx * fy * scale;
          red = unit(
            red +
              light[tl]! * a +
              light[tr]! * d +
              light[bl]! * e +
              light[br]! * f,
          );
          green = unit(
            green +
              light[tl + 1]! * a +
              light[tr + 1]! * d +
              light[bl + 1]! * e +
              light[br + 1]! * f,
          );
          blue = unit(
            blue +
              light[tl + 2]! * a +
              light[tr + 2]! * d +
              light[bl + 2]! * e +
              light[br + 2]! * f,
          );
        }
      }
      // Screen on premultiplied channels. A transparent layer only gains
      // coverage where a light actually reaches it.
      const grainOffset = grain ? (noise() - noise()) * grain * 255 : 0;
      const coverage =
        alpha === 1 ? 1 : alpha + (1 - alpha) * Math.max(red, green, blue);
      const ar = Math.min(1, r * factor) * alpha;
      const ag = Math.min(1, g * factor) * alpha;
      const ab = Math.min(1, b * factor) * alpha;
      red = ar + (1 - ar) * red;
      green = ag + (1 - ag) * green;
      blue = ab + (1 - ab) * blue;
      if (alpha < 1) {
        if (!coverage) continue;
        red /= coverage;
        green /= coverage;
        blue /= coverage;
        data[i + 3] = coverage * 255;
      }
      if (saturation !== 1) {
        const gray = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
        red = gray + (red - gray) * saturation;
        green = gray + (green - gray) * saturation;
        blue = gray + (blue - gray) * saturation;
      }
      data[i] = encode(red) + grainOffset;
      data[i + 1] = encode(green) + grainOffset;
      data[i + 2] = encode(blue) + grainOffset;
    }
  }
}

export function applyLight(
  ctx: CanvasRenderingContext2D,
  options: LightOptions,
) {
  const { width, height } = ctx.canvas;
  const pixels = ctx.getImageData(0, 0, width, height);
  gradePixels(pixels, options);
  ctx.putImageData(pixels, 0, 0);
}
