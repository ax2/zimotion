import type { Fps } from "../../core/src/clock.js";
import { temporalDifference } from "./pixel-difference.js";

interface Source {
  readonly frame: number;
  readonly shot: string;
  readonly digest: string;
  readonly data: Buffer;
}
export interface FramePair extends ReturnType<typeof temporalDifference> {
  readonly shot: string;
  readonly from: number;
  readonly to: number;
}
export interface MotionWarning {
  readonly shot: string;
  readonly frame: number;
  readonly code: "motion_pulse" | "motion_hold";
  readonly startFrame: number;
  readonly endFrame: number;
}

export function holdThresholdFrames(fps: Fps) {
  return Math.max(3, Math.ceil(fps.numerator / fps.denominator / 5));
}

export function motionReview(fps: Fps, still: boolean) {
  const thresholds = {
    holdFrames: holdThresholdFrames(fps),
    pulseChange: 0.22,
    lumaStep: 0.28,
    lumaRecovery: 0.08,
  };
  const pairs: FramePair[] = [];
  const peaks = new Map<string, FramePair>();
  const cuts: number[] = [];
  const warnings: MotionWarning[] = [];
  let previous: Source | undefined;
  let beforeDigest: string | undefined;
  let hold = 0;

  function flush() {
    if (previous && previous.frame + 1 - hold >= thresholds.holdFrames)
      warnings.push({
        code: "motion_hold",
        shot: previous.shot,
        frame: hold,
        startFrame: hold,
        endFrame: previous.frame + 1,
      });
  }

  function add(sample: Source) {
    if (still) return;
    const { frame, shot } = sample;
    if (!previous || previous.frame + 1 !== frame || previous.shot !== shot) {
      if (previous && previous.frame + 1 === frame) cuts.push(frame);
      flush();
      previous = sample;
      hold = frame;
      beforeDigest = undefined;
      return;
    }

    const pair = {
      shot,
      from: previous.frame,
      to: frame,
      ...temporalDifference(previous.data, sample.data),
    };
    if (pair.changedPixels) {
      flush();
      hold = frame;
    }
    const first = pairs.at(-1);
    if (
      beforeDigest !== undefined &&
      first &&
      Math.min(first.meanChange, pair.meanChange) >= thresholds.pulseChange &&
      (sample.digest === beforeDigest ||
        (Math.min(Math.abs(first.lumaDelta), Math.abs(pair.lumaDelta)) >=
          thresholds.lumaStep &&
          Math.abs(first.lumaDelta + pair.lumaDelta) <=
            thresholds.lumaRecovery))
    ) {
      warnings.push({
        shot,
        code: "motion_pulse",
        frame: previous.frame,
        startFrame: first.from,
        endFrame: frame + 1,
      });
    }
    pairs.push(pair);
    const peak = peaks.get(shot);
    if (!peak || pair.meanChange > peak.meanChange) peaks.set(shot, pair);
    beforeDigest = previous.digest;
    previous = sample;
  }

  function finish() {
    flush();
    previous = undefined;
    return {
      state: still
        ? ("image" as const)
        : pairs.length
          ? ("analyzed" as const)
          : ("no_adjacent_pairs" as const),
      thresholds,
      pairs,
      cuts,
      peaks: [...peaks.values()],
      warnings,
    };
  }
  return { add, finish };
}
