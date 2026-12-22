import type { PNG } from "pngjs";

/** A local suggestion. Passing a frame to evidence remains an explicit choice. */
export interface SuggestedFrame {
  readonly frame: number;
  readonly reason: "signal" | "only" | "first" | "last" | "shot" | "variation";
  readonly codes: readonly string[];
}

const side = 12;
const steps = 4;
const size = side * steps;
const cells = side * side;

// Sample a fixed number of pixels even on a large poster. Compare premultiplied
// color, so hidden RGB behind alpha zero cannot drive a composition choice.
export function frameColors({
  width,
  height,
  data,
}: Pick<PNG, "width" | "height" | "data">) {
  const result = new Uint8Array(4 * cells);
  const count = steps * steps;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      let red = 0,
        green = 0,
        blue = 0,
        alpha = 0;
      for (let v = 0; v < steps; v++) {
        const py = Math.floor(((y * steps + v + 0.5) * height) / size);
        for (let u = 0; u < steps; u++) {
          const px = Math.floor(((x * steps + u + 0.5) * width) / size);
          const i = (py * width + px) * 4;
          const a = data[i + 3]!;
          red += data[i]! * a;
          green += data[i + 1]! * a;
          blue += data[i + 2]! * a;
          alpha += a;
        }
      }
      const j = (y * side + x) * 4;
      result[j] = Math.round(red / (count * 255));
      result[j + 1] = Math.round(green / (count * 255));
      result[j + 2] = Math.round(blue / (count * 255));
      result[j + 3] = Math.round(alpha / count);
    }
  }
  return result;
}

// Cubic differences let a localized change compete with a broad shift in tint.
// Evaluate with integer products. One cell covers many source pixels.
function distance(a: Uint8Array, b: Uint8Array) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const delta = Math.abs(a[i]! - b[i]!);
    sum += delta * delta * delta;
  }
  return sum;
}

// A repeated sample can be a held pose. Keep the code on a selected frame,
// but do not use it to claim a seat ahead of distinct compositions.
const priority: readonly string[] = [
  "seek_mismatch",
  "caption_unchanged",
  "transparent",
  "near_black",
  "near_white",
  "solid_color",
  "motion_pulse",
  "text_clipped",
  "text_overlap",
  "text_unsafe",
  "text_small",
  "text_revealing",
  "text_scan_limit",
  "motion_hold",
];

export interface FrameCandidate {
  readonly frame: number;
  readonly shot: string;
  readonly digest: string;
  readonly colors: Uint8Array;
}

/** Internal to quality. At most 48 actual samples and six suggestions. */
export function suggestFrames(
  samples: readonly FrameCandidate[],
  warnings: readonly { frame: number; shot: string; code: string }[],
): SuggestedFrame[] {
  const ordered = [...samples].sort((a, b) => a.frame - b.frame);
  if (!ordered.length) return [];
  const first = ordered[0]!,
    last = ordered.at(-1)!;
  const codes = new Map(ordered.map((s) => [s.frame, new Set<string>()]));
  const byFrame = new Map(ordered.map((s) => [s.frame, s]));
  for (const w of warnings) {
    if (!w.code.startsWith("audio_") && byFrame.get(w.frame)?.shot === w.shot)
      codes.get(w.frame)!.add(w.code);
  }
  const picked = new Map<FrameCandidate, SuggestedFrame>();
  const covered = new Set<string>();
  const shots = new Set<string>();
  const digests = new Set<string>();
  function add(sample: FrameCandidate, reason: SuggestedFrame["reason"]) {
    const signals = [...codes.get(sample.frame)!].sort();
    picked.set(sample, { frame: sample.frame, reason, codes: signals });
    for (const code of signals) covered.add(code);
    shots.add(sample.shot);
    digests.add(sample.digest);
  }
  if (first === last) {
    add(first, "only");
  } else {
    // One example per kind of warning. Break ties in favor of an endpoint
    // and then the earlier sample. A new issue can justify identical pixels.
    for (const code of priority) {
      if (picked.size >= 6) break;
      if (covered.has(code)) continue;
      const matches = (s: FrameCandidate) => codes.get(s.frame)!.has(code);
      const sample = [first, last].find(matches) ?? ordered.find(matches);
      if (sample) add(sample, "signal");
    }
    if (picked.size < 6 && !digests.has(first.digest)) add(first, "first");
    if (picked.size < 6 && !digests.has(last.digest)) add(last, "last");
  }
  while (picked.size < 6) {
    let best: FrameCandidate | undefined;
    let bestScore = -1,
      gap = -1;
    let newShot = false;
    const chosen = [...picked.keys()];
    for (const s of ordered) {
      if (digests.has(s.digest)) continue;
      const fresh = !shots.has(s.shot);
      if (newShot && !fresh) continue;
      const delta = Math.min(
        ...chosen.map((p) => distance(s.colors, p.colors)),
      );
      // Suppress minor changes inside an already represented shot.
      if (!fresh && delta < 27 * cells) continue;
      const interval = Math.min(
        ...chosen.map((p) => Math.abs(s.frame - p.frame)),
      );
      const score = delta * interval;
      if (
        fresh === newShot &&
        (score < bestScore || (score === bestScore && interval <= gap))
      )
        continue;
      best = s;
      newShot = fresh;
      bestScore = score;
      gap = interval;
    }
    if (!best) break;
    add(best, shots.has(best.shot) ? "variation" : "shot");
  }
  return [...picked.values()].sort((a, b) => a.frame - b.frame);
}
