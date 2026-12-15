import type { Project } from "../../core/src/project.js";

const tracks = (project: Project) =>
  project.schemaVersion === 2 ? (project.captions ?? []) : [];

export function captionReviewFrames(
  defaults: number[],
  still: boolean,
  ...projects: Project[]
) {
  if (still) return defaults;
  const all = projects.flatMap(tracks);
  if (!all.length || defaults.length >= 48) return defaults;
  const frames = new Set(defaults);
  const limit = Math.min(48, frames.size + 16);
  // Spread scarce samples across the whole program instead of always
  // inspecting the first subtitle track or the opening seconds.
  function include(candidates: Set<number>) {
    const available = limit - frames.size;
    if (available <= 0) return;
    const sorted = [...candidates]
      .filter((f) => !frames.has(f))
      .sort((a, b) => a - b);
    if (sorted.length <= available) sorted.forEach((f) => frames.add(f));
    else
      for (let i = 0; i < available; i++)
        frames.add(
          sorted[Math.floor(((i + 0.5) * sorted.length) / available)]!,
        );
  }
  const hidden = new Set<number>(),
    starts = new Set<number>(),
    edges = new Set<number>();
  for (const track of all)
    for (const cue of track.cues) {
      const { startFrame, endFrame } = cue;
      if (!defaults.some((n) => n >= startFrame && n < endFrame))
        hidden.add(startFrame);
      starts.add(startFrame);
      edges.add(endFrame - 1);
      if (startFrame) edges.add(startFrame - 1);
      if (endFrame < projects[0]!.durationFrames) edges.add(endFrame);
    }
  include(hidden);
  if (frames.size < limit) {
    for (const track of all)
      for (const cue of track.cues)
        for (const word of cue.words ?? []) starts.add(word.startFrame);
    include(starts);
    include(edges);
  }
  return [...frames].sort((a, b) => a - b);
}

export function captionCoverage(project: Project, frames: readonly number[]) {
  return tracks(project).map((track) => {
    let words = 0,
      sampledWords = 0,
      sampled = 0,
      firstUnsampled: number | undefined;
    for (const { startFrame, endFrame, words: parts } of track.cues) {
      const active = frames.filter((n) => n >= startFrame && n < endFrame);
      if (active.length) sampled++;
      else firstUnsampled ??= startFrame;
      if (!parts) continue;
      words += parts.length;
      if (!active.length) continue;
      for (const [i, part] of parts.entries()) {
        const end = parts[i + 1]?.startFrame ?? endFrame;
        if (active.some((n) => n >= part.startFrame && n < end)) sampledWords++;
      }
    }
    return {
      id: track.id,
      mode: track.mode,
      cues: track.cues.length,
      sampled,
      words,
      sampledWords,
      ...(firstUnsampled !== undefined && { firstUnsampled }),
    };
  });
}
