// D65 sRGB. The Oklab transform uses Björn Ottosson's published 2021
// coefficients (https://bottosson.github.io/posts/oklab/).
type Triple = readonly [number, number, number];
interface Color {
  readonly rgb: Triple;
  readonly alpha: number;
}
export interface ColorStop {
  readonly at: number;
  readonly color: string;
}
export interface ColorOptions {
  readonly space?: "oklab" | "oklch" | "linear-srgb";
  readonly hue?: "shorter" | "longer" | "increasing" | "decreasing";
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const degrees = Math.PI / 180;
const tau = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const byte = (v: number) =>
  Math.round(clamp(v) * 255)
    .toString(16)
    .padStart(2, "0");

export function srgbToLinear(value: number) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(value: number) {
  return value <= 0.0031308
    ? 12.92 * value
    : 1.055 * value ** (1 / 2.4) - 0.055;
}

function parse(color: string): Color {
  if (
    typeof color !== "string" ||
    !/^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/iu.test(color)
  )
    throw new TypeError("Expected #RGB, #RGBA, #RRGGBB or #RRGGBBAA");
  const hex =
    color.length < 6
      ? [...color.slice(1)].map((c) => c + c).join("")
      : color.slice(1);
  const part = (start: number) =>
    Number.parseInt(hex.slice(start, start + 2), 16) / 255;
  return {
    rgb: [srgbToLinear(part(0)), srgbToLinear(part(2)), srgbToLinear(part(4))],
    alpha: hex.length === 8 ? part(6) : 1,
  };
}

export function linearRgb(color: string): Triple {
  const { rgb, alpha } = parse(color);
  if (alpha !== 1) throw new TypeError("Use an opaque display color");
  return rgb;
}
function format({ rgb, alpha }: Color) {
  const opacity = byte(alpha);
  return (
    "#" +
    rgb.map((v) => byte(linearToSrgb(v))).join("") +
    (opacity === "ff" ? "" : opacity)
  );
}

function lab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function linear(light: number, a: number, b: number): Triple {
  const l = (light + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (light - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (light - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function gamut(light: number, a: number, b: number): Triple {
  const inside = (rgb: Triple) =>
    rgb.every((v) => v >= -1e-7 && v <= 1.0000001);
  const direct = linear(light, a, b);
  if (inside(direct)) return direct;
  // Search on a constant-lightness, constant-hue ray. Hard channel clipping
  // moves hues, which is particularly visible across a saturated gradient.
  let low = 0,
    high = 1;
  for (let step = 0; step < 18; step++) {
    const scale = (low + high) * 0.5;
    if (inside(linear(light, a * scale, b * scale))) low = scale;
    else high = scale;
  }
  return linear(light, a * low, b * low);
}

export function oklch(
  lightness: number,
  chroma: number,
  hue: number,
  alpha = 1,
) {
  if (
    ![lightness, chroma, hue, alpha].every(Number.isFinite) ||
    lightness < 0 ||
    lightness > 1 ||
    chroma < 0 ||
    alpha < 0 ||
    alpha > 1
  )
    throw new RangeError(
      "Use lightness and alpha in [0,1], nonnegative chroma and finite hue in degrees",
    );
  const angle = (hue % 360) * degrees;
  // The entire sRGB gamut fits inside this chroma boundary.
  const c = Math.min(1, chroma);
  return format({
    rgb: gamut(lightness, c * Math.cos(angle), c * Math.sin(angle)),
    alpha,
  });
}

function rotation(from: number, to: number, mode: ColorOptions["hue"]) {
  let diff = to - from;
  if (mode === "increasing") return diff < 0 ? diff + tau : diff;
  if (mode === "decreasing") return diff > 0 ? diff - tau : diff;
  if (mode === "longer") {
    if (diff > 0 && diff < Math.PI) diff -= tau;
    else if (diff <= 0 && diff > -Math.PI) diff += tau;
  } else {
    if (diff > Math.PI) diff -= tau;
    else if (diff < -Math.PI) diff += tau;
  }
  return diff;
}

function segment(
  left: Color,
  right: Color,
  space: ColorOptions["space"],
  hue: ColorOptions["hue"],
) {
  const a = space === "linear-srgb" ? left.rgb : lab(left.rgb);
  const b = space === "linear-srgb" ? right.rgb : lab(right.rgb);
  const ca = Math.hypot(a[1], a[2]),
    cb = Math.hypot(b[1], b[2]);
  let start = Math.atan2(a[2], a[1]),
    end = Math.atan2(b[2], b[1]);
  const powerless =
    ca < 1e-7 || cb < 1e-7 || left.alpha === 0 || right.alpha === 0;
  if (ca < 1e-7 || left.alpha === 0) start = end;
  if (cb < 1e-7 || right.alpha === 0) end = start;
  const angle = powerless ? 0 : rotation(start, end, hue);
  return (t: number) => {
    if (t <= 0) return format(left);
    if (t >= 1) return format(right);
    const alpha = lerp(left.alpha, right.alpha, t);
    if (alpha === 0) return "#00000000";
    // Premultiply non-angular components. An invisible color must not
    // introduce a colored fringe at the edge of an opaque one.
    const f = (right.alpha * t) / alpha;
    const light = lerp(a[0], b[0], f);
    if (space === "oklch") {
      const c = lerp(ca, cb, f),
        h = start + angle * t;
      return format({
        rgb: gamut(light, c * Math.cos(h), c * Math.sin(h)),
        alpha,
      });
    }
    const v = lerp(a[1], b[1], f),
      w = lerp(a[2], b[2], f);
    return format({
      rgb: space === "linear-srgb" ? [light, v, w] : gamut(light, v, w),
      alpha,
    });
  };
}

export function colorRamp(
  stops: readonly string[] | readonly ColorStop[],
  { space = "oklab", hue = "shorter" }: ColorOptions = {},
) {
  if (!Array.isArray(stops) || stops.length < 2)
    throw new TypeError("Expected two or more color stops");
  if (
    !["oklab", "oklch", "linear-srgb"].includes(space) ||
    !["shorter", "longer", "increasing", "decreasing"].includes(hue)
  )
    throw new TypeError("Unsupported color space or hue interpolation");
  const points = Array.from(
    stops as readonly (string | ColorStop)[],
    (stop, i) => {
      if (typeof stop === "string")
        return { at: i / (stops.length - 1), color: parse(stop) };
      return { at: stop.at, color: parse(stop.color) };
    },
  );
  const segments = points.slice(1).map((point, i) => {
    const before = points[i]!;
    if (
      !(
        Number.isFinite(before.at) &&
        Number.isFinite(point.at) &&
        before.at >= 0 &&
        point.at <= 1 &&
        before.at < point.at
      )
    )
      throw new RangeError("Color stops must increase strictly within [0,1]");
    return {
      start: before.at,
      end: point.at,
      at: segment(before.color, point.color, space, hue),
    };
  });
  return (progress: number) => {
    if (!Number.isFinite(progress))
      throw new RangeError("Expected finite color progress");
    const current =
      segments.find((item) => progress <= item.end) ??
      segments[segments.length - 1]!;
    return current.at(
      (progress - current.start) / (current.end - current.start),
    );
  };
}

export function mixColor(
  a: string,
  b: string,
  progress: number,
  options?: ColorOptions,
) {
  return colorRamp([a, b], options)(progress);
}

export function contrastRatio(a: string, b: string) {
  function luminance(color: string) {
    const {
      rgb: [r, g, b],
      alpha,
    } = parse(color);
    if (alpha !== 1) throw new TypeError("Use opaque colors after compositing");
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const l = luminance(a),
    r = luminance(b);
  return (Math.max(l, r) + 0.05) / (Math.min(l, r) + 0.05);
}
