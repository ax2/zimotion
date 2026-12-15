import { planShotTransitions } from "../../core/src/shot-transition.js";
import type { Layer } from "../../core/src/layered-project.js";
import type { Project } from "../../core/src/project.js";
import type { LayerComposite } from "../../core/src/composite.js";
import { compileMotion, type MotionClip } from "../../core/src/motion.js";

type Interval = { start: number; end: number; path: string };
function landmarks(project: Project) {
  const spans: Interval[] = [],
    centers = new Set<number>(),
    edges = new Set<number>();
  let remaining = 32768,
    truncated = false;
  const result = () => ({ spans, centers, edges, truncated });
  if (
    project.schemaVersion !== 2 ||
    (!project.shots.some((shot) => shot.transition) &&
      !project.scenes.some(
        (s) => s.kind === "group" && s.layers.some((l) => l.composite),
      ))
  )
    return result();
  const plans = planShotTransitions(project);
  const scenes = new Map(project.scenes.map((s) => [s.id, s]));
  // Only the motion compiler defines clip duration. Never expand an entire
  // repeated track to discover its final frame.
  const lengths = new Map<MotionClip, number>();
  function duration(clip: MotionClip) {
    let n = lengths.get(clip);
    if (n === undefined) {
      n = compileMotion({
        schemaVersion: 1,
        tracks: [{ id: "probe", clip }],
      }).durationFrames;
      lengths.set(clip, n);
    }
    return n;
  }
  function charge() {
    if (remaining > 0) {
      remaining--;
      return true;
    }
    truncated = true;
    return false;
  }
  function scan(
    composite: LayerComposite,
    origin: number,
    start: number,
    end: number,
  ) {
    function mark(f: number, center = false) {
      if (f >= start && f < end) (center ? centers : edges).add(f);
    }
    function visit(clip: MotionClip, zero: number, sign: number) {
      if (!charge()) return;
      const n = duration(clip),
        last = zero + sign * (n - 1);
      if (Math.max(zero, last) < start || Math.min(zero, last) >= end) return;
      mark(zero);
      mark(last);
      switch (clip.kind) {
        case "hold":
          break;
        case "keyframes": {
          let prev: number | undefined;
          for (const pt of clip.points) {
            if (!charge()) break;
            const f = zero + sign * pt.frame;
            mark(f);
            if (prev !== undefined) {
              const lo = Math.max(start, Math.min(prev, f)),
                hi = Math.min(end - 1, Math.max(prev, f));
              if (lo <= hi) mark(lo + Math.floor((hi - lo) / 2), true);
            }
            prev = f;
          }
          break;
        }
        case "sequence": {
          let k = zero;
          for (const child of clip.clips) {
            if (!remaining) {
              truncated = true;
              break;
            }
            visit(child, k, sign);
            k += sign * duration(child);
          }
          break;
        }
        case "reverse":
          visit(clip.clip, last, -sign);
          break;
        case "repeat": {
          const step = duration(clip.clip);
          const first = Math.max(
            0,
            Math.floor((sign > 0 ? start - zero : zero - (end - 1)) / step),
          );
          const finish = Math.min(
            clip.count - 1,
            Math.floor((sign > 0 ? end - 1 - zero : zero - start) / step),
          );
          const count = finish - first + 1;
          const take = Math.min(32, count);
          if (count > take) truncated = true;
          for (let i = 0; i < take; i++) {
            if (!remaining) {
              truncated = true;
              break;
            }
            const k =
              first +
              (take === 1
                ? 0
                : Math.floor(((finish - first) * i) / (take - 1)));
            visit(clip.clip, zero + sign * k * step, sign);
          }
        }
      }
    }
    for (const [name, value] of Object.entries(composite)) {
      const vs = name === "reveal" ? Object.values(value) : [value];
      for (const v of vs)
        if (v && typeof v === "object") visit(v as MotionClip, origin, 1);
    }
  }
  function expand(
    source: string | readonly Layer[],
    offset: number,
    start: number,
    end: number,
    path: string,
    fixed?: number,
  ) {
    const scene = typeof source === "string" ? scenes.get(source)! : undefined;
    if (scene && scene.kind !== "group") return;
    const children = typeof source === "string" ? scene!.layers : source;
    for (const layer of children) {
      if (!charge()) break;
      if (
        fixed !== undefined &&
        (fixed < layer.startFrame || fixed >= layer.endFrame)
      )
        continue;
      const origin = offset + layer.startFrame;
      const a = fixed === undefined ? Math.max(origin, start) : start,
        b = fixed === undefined ? Math.min(end, offset + layer.endFrame) : end;
      if (a >= b) continue;
      const child = path + "/" + layer.id;
      if (layer.composite) {
        spans.push({ start: a, end: b, path: child });
        centers.add(a + Math.floor((b - a) / 2));
        edges.add(a);
        edges.add(b - 1);
        if (a > 0) edges.add(a - 1);
        if (b < project.durationFrames) edges.add(b);
        if (fixed === undefined) scan(layer.composite, origin, a, b);
      }
      const frozen =
        layer.playback === "hold"
          ? layer.sourceStartFrame
          : fixed !== undefined
            ? layer.sourceStartFrame + (fixed - layer.startFrame)
            : undefined;
      expand(
        layer.scene,
        frozen === undefined ? origin - layer.sourceStartFrame : 0,
        a,
        b,
        child,
        frozen,
      );
    }
  }
  for (const shot of project.shots) {
    if (!charge()) break;
    const plan = plans.get(shot.id);
    if (plan)
      expand(
        plan.layers,
        shot.startFrame,
        shot.startFrame,
        plan.summary.completeFrame,
        plan.path,
      );
    expand(
      shot.scene,
      shot.startFrame - shot.sourceStartFrame,
      plan?.summary.completeFrame ?? shot.startFrame,
      shot.endFrame,
      shot.id,
    );
  }
  return result();
}

function coverage(
  data: ReturnType<typeof landmarks>,
  frames: readonly number[],
) {
  const { spans, centers, edges, truncated } = data;
  const all = new Set([...centers, ...edges]);
  const missing = [...all]
    .filter((x) => !frames.includes(x))
    .sort((a, b) => a - b);
  const missed = spans.filter(
    (s) => !frames.some((f) => f >= s.start && f < s.end),
  );
  return {
    placements: spans.length,
    sampledPlacements: spans.length - missed.length,
    ...(missed.length && { firstUnseenPlacement: missed[0]! }),
    landmarks: all.size,
    sampledLandmarks: all.size - missing.length,
    ...(missing.length && { firstUnsampled: missing[0]! }),
    truncated,
  };
}

export function compositeReviewFrames(
  defaults: number[],
  still: boolean,
  ...projects: Project[]
) {
  const candidates = projects.map(landmarks);
  const frames = new Set(defaults);
  const limit = Math.min(48, frames.size + 16);
  if (!still) {
    for (const field of ["centers", "edges"] as const) {
      const space = limit - frames.size;
      if (space <= 0) break;
      const sorted = [
        ...new Set(candidates.flatMap((data) => [...data[field]])),
      ]
        .filter((f) => !frames.has(f))
        .sort((a, b) => a - b);
      const take = Math.min(sorted.length, space);
      for (let i = 0; i < take; i++)
        frames.add(sorted[Math.floor(((i + 0.5) * sorted.length) / take)]!);
    }
  }
  const selected = [...frames].sort((a, b) => a - b);
  return {
    frames: selected,
    coverage: candidates.some((d) => d.spans.length || d.truncated)
      ? candidates.map((d) => coverage(d, selected))
      : undefined,
  };
}
