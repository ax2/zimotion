import { createHash } from "node:crypto";
import type { Project } from "../../core/src/project.js";
import { holdThresholdFrames } from "./motion-review.js";

interface Hold {
  readonly shot: string;
  readonly startFrame: number;
  readonly endFrame: number;
}
const length = (hold: Hold) => hold.endFrame - hold.startFrame;

export interface FrameSequence {
  /** SHA-256 of the ordered lowercase PNG digests joined by LF. */
  readonly sha256: string;
  readonly holdThresholdFrames: number;
  readonly holdCount: number;
  /** Total length of qualifying runs, including the first frame of each. */
  readonly heldFrames: number;
  /** Up to eight runs of identical PNGs within a shot, longest first. */
  readonly longestHolds: readonly Hold[];
}

/** Workers can finish out of order. Keep only the digests ahead of the next
 * expected frame, never the PNGs. Project validation guarantees contiguous cuts. */
export function frameSequence(project: Project) {
  const shots = project.schemaVersion === 1 ? project.scenes : project.shots;
  const threshold = holdThresholdFrames(project.fps);
  const sequence = createHash("sha256");
  const pending = new Map<number, string>();
  const longestHolds: Hold[] = [];
  let previous: string | undefined;
  let next = 0,
    shot = 0,
    start = 0,
    holdCount = 0,
    heldFrames = 0;

  function closeRun() {
    const size = next - start;
    if (size >= threshold) {
      heldFrames += size;
      holdCount++;
      longestHolds.push({
        shot: shots[shot]!.id,
        startFrame: start,
        endFrame: next,
      });
      longestHolds.sort(
        (a, b) => length(b) - length(a) || a.startFrame - b.startFrame,
      );
      if (longestHolds.length > 8) longestHolds.pop();
    }
    start = next;
  }

  function add(frame: number, png: Buffer) {
    if (
      !Number.isSafeInteger(frame) ||
      frame < next ||
      frame >= project.durationFrames ||
      pending.has(frame)
    )
      throw new RangeError("Unexpected frame number in rendered sequence");
    pending.set(frame, createHash("sha256").update(png).digest("hex"));
    while (pending.has(next)) {
      const digest = pending.get(next)!;
      pending.delete(next);
      if (next) sequence.update("\n");
      sequence.update(digest);
      const cut = next === shots[shot]!.endFrame;
      if (cut || previous !== digest) closeRun();
      if (cut) shot++;
      previous = digest;
      next++;
    }
  }

  function finish(): FrameSequence {
    if (next !== project.durationFrames)
      throw new RangeError("Missing frames in rendered sequence");
    closeRun();
    return {
      sha256: sequence.digest("hex"),
      holdThresholdFrames: threshold,
      holdCount,
      heldFrames,
      longestHolds,
    };
  }
  return { add, finish };
}
