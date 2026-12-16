export interface ReviewNote {
  readonly frame: number;
  readonly shot: string;
  readonly decision: "revise" | "intentional";
  readonly text: string;
  readonly warning?: number;
  readonly point?: { readonly x: number; readonly y: number };
}

export interface ReviewNotes {
  readonly schemaVersion: 1;
  readonly reportSha256: string;
  readonly entries: readonly ReviewNote[];
}

export interface ReviewBinding {
  readonly reportSha256: string;
  readonly width: number;
  readonly height: number;
  readonly samples: readonly {
    readonly frame: number;
    readonly shot: string;
  }[];
  readonly warnings: readonly {
    readonly frame: number;
    readonly shot: string;
    readonly code: string;
  }[];
}

// This file is compiled once and shared by the host and the offline page.
// No paths, HTML, browser globals, or Node dependencies are needed to parse notes.
function record(
  value: unknown,
  fields: readonly string[],
): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).every((k) => fields.includes(k))
  );
}
function unsigned(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
export class ReviewNoteError extends TypeError {}

export function parseReviewNotes(
  value: unknown,
  binding: ReviewBinding,
): ReviewNotes {
  if (
    !record(value, ["schemaVersion", "reportSha256", "entries"]) ||
    value.schemaVersion !== 1 ||
    typeof value.reportSha256 !== "string" ||
    !/^[a-f0-9]{64}$/u.test(value.reportSha256) ||
    !Array.isArray(value.entries) ||
    !value.entries.length ||
    value.entries.length > 128
  )
    throw new ReviewNoteError("需要 1 至 128 条有效的 ZiMotion v1 批注。");
  if (value.reportSha256 !== binding.reportSha256)
    throw new ReviewNoteError("批注与审片报告不匹配，请使用原报告。");
  const seen = new Set<string>();
  const entries: ReviewNote[] = Array.from(value.entries, (raw: unknown) => {
    if (
      !record(raw, ["frame", "shot", "decision", "text", "warning", "point"]) ||
      !unsigned(raw.frame) ||
      typeof raw.shot !== "string" ||
      !raw.shot.length ||
      (raw.decision !== "revise" && raw.decision !== "intentional") ||
      typeof raw.text !== "string" ||
      !raw.text.trim() ||
      raw.text.includes("\0") ||
      [...raw.text].length > 512
    )
      throw new ReviewNoteError(
        "请为每条批注选择处理方式并填写 1 至 512 字的说明。",
      );
    const { frame, shot, decision, warning, point } = raw;
    if (!binding.samples.some((s) => s.frame === frame && s.shot === shot))
      throw new ReviewNoteError("批注指向未检查的帧或错误的镜头。");
    if (warning !== undefined) {
      if (!unsigned(warning)) throw new ReviewNoteError("检查点编号无效。");
      const issue = binding.warnings[warning];
      if (!issue || issue.frame !== frame || issue.shot !== shot)
        throw new ReviewNoteError("批注与检查点不匹配。");
    }
    if (
      point !== undefined &&
      (!record(point, ["x", "y"]) ||
        !unsigned(point.x) ||
        !unsigned(point.y) ||
        point.x >= binding.width ||
        point.y >= binding.height)
    )
      throw new ReviewNoteError("批注坐标超出原图。");
    const key = frame + ":" + (warning ?? "frame");
    if (seen.has(key)) throw new ReviewNoteError("同一帧或检查点有重复批注。");
    seen.add(key);
    return {
      frame,
      shot,
      decision,
      text: raw.text.trim(),
      ...(warning !== undefined && { warning }),
      ...(point !== undefined && {
        point: { x: point.x as number, y: point.y as number },
      }),
    };
  });
  return { schemaVersion: 1, reportSha256: value.reportSha256, entries };
}
