type FileDigest = { sha256: string; bytes: number };
export type FileDetail =
  | { mode: "digest"; reason: "resource" | "size" | "encoding" | "budget" }
  | { mode: "lines" | "block"; insertions: number; deletions: number };
export interface SourceChange {
  readonly path: string;
  readonly status: "added" | "removed" | "modified";
  readonly before?: FileDigest;
  readonly after?: FileDigest;
  readonly detail: FileDetail;
}

export type SourceRow = {
  readonly type: "same" | "remove" | "add";
  readonly before: number | undefined;
  readonly after: number | undefined;
  readonly line: string;
};

// Keep the line ending as part of the token. A CRLF change or a missing
// final newline is a real byte change, even when the code renders identically.
export function lines(text: string) {
  return text.match(/[^\r\n]*(?:\r\n?|\n)|[^\r\n]+$/gu) ?? [];
}

// Trim the unchanged border, then align the middle by longest common
// subsequence. A shared cell budget bounds work even across many files.
// For a large rewrite, showing the full removal and insertion is exact too.
export function compareLines(
  a: readonly string[],
  b: readonly string[],
  budget: { cells: number },
) {
  let i = 0,
    j = 0,
    endA = a.length,
    endB = b.length;
  const rows: SourceRow[] = [];
  const same = () =>
    rows.push({ type: "same", line: a[i]!, before: ++i, after: ++j });
  const remove = () =>
    rows.push({ type: "remove", line: a[i]!, before: ++i, after: undefined });
  const add = () =>
    rows.push({ type: "add", line: b[j]!, before: undefined, after: ++j });
  while (i < endA && j < endB && a[i] === b[j]) same();
  while (i < endA && j < endB && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const x = i,
    y = j,
    cols = endB - y + 1,
    cells = (endA - x + 1) * cols;
  const block = i < endA && j < endB && cells > budget.cells;
  if (!block && i < endA && j < endB) {
    budget.cells -= cells;
    const lengths = new Uint32Array(cells);
    for (let p = endA - 1; p >= x; p--)
      for (let q = endB - 1; q >= y; q--) {
        const k = (p - x) * cols + q - y;
        lengths[k] =
          a[p] === b[q]
            ? 1 + lengths[k + cols + 1]!
            : Math.max(lengths[k + 1]!, lengths[k + cols]!);
      }
    while (i < endA && j < endB) {
      const k = (i - x) * cols + j - y;
      if (a[i] === b[j]) same();
      else if (lengths[k + cols]! >= lengths[k + 1]!) remove();
      else add();
    }
  }
  while (i < endA) remove();
  while (j < endB) add();
  while (i < a.length) same();
  return { rows, block };
}
