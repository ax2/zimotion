export interface VideoEncoding {
  /** libx264 constant rate factor for MP4 only. Omission keeps the encoder default. */
  readonly crf?: number;
}

export function isCrf(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 51
  );
}

// Use the same checks for new submissions and persisted job definitions.
// Omission must preserve the bytes of legacy snapshots. Zero is explicit.
export function videoEncoding(crf: unknown, hasVideo: boolean): VideoEncoding {
  if (crf === undefined) return {};
  if (!isCrf(crf)) throw new RangeError("crf must be an integer from 0 to 51");
  if (!hasVideo) throw new RangeError("crf requires an MP4 video render");
  return { crf };
}
