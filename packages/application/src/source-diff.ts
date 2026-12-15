import { createHash } from "node:crypto";
import { extname } from "node:path";
import { assertOutputOutsideProject, publishFile } from "./files.js";
import { authoredProject, editable, sourceLimitBytes } from "./revision.js";
import { sourcePage } from "./source-page.js";
import {
  compareLines,
  lines,
  type SourceRow,
  type SourceChange,
  type FileDetail,
} from "./source-lines.js";
export type { SourceChange } from "./source-lines.js";
type SourceTree = Awaited<ReturnType<typeof authoredProject>>;
function digest(file: Buffer) {
  return {
    bytes: file.length,
    sha256: createHash("sha256").update(file).digest("hex"),
  };
}
function fileDetails(
  path: string,
  before: SourceTree,
  after: SourceTree,
  budget: { bytes: number; lines: number; cells: number },
): { detail: FileDetail; rows: SourceRow[] } {
  const skip = (reason: "resource" | "size" | "encoding" | "budget") => ({
    detail: { mode: "digest" as const, reason },
    rows: [],
  });
  if (
    !editable(path) ||
    before.assets.has(path.toLowerCase()) ||
    after.assets.has(path.toLowerCase())
  )
    return skip("resource");
  const old = before.files.get(path),
    current = after.files.get(path);
  const left = old?.length ?? 0,
    right = current?.length ?? 0;
  if (left > sourceLimitBytes || right > sourceLimitBytes) return skip("size");
  if (left + right > budget.bytes) return skip("budget");
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let a: string[], b: string[];
  try {
    a = lines(decoder.decode(old));
    b = lines(decoder.decode(current));
  } catch (e) {
    if (e instanceof TypeError) return skip("encoding");
    throw e;
  }
  if (a.length + b.length > budget.lines) return skip("budget");
  budget.bytes -= left + right;
  budget.lines -= a.length + b.length;
  const { rows, block } = compareLines(a, b, budget);
  return {
    detail: {
      mode: block ? "block" : "lines",
      insertions: rows.filter((r) => r.type === "add").length,
      deletions: rows.filter((r) => r.type === "remove").length,
    },
    rows,
  };
}

export async function compareProgramSources(
  project: string,
  revision: string,
  output: string,
) {
  if (extname(output).toLowerCase() !== ".html")
    throw new Error("Choose a new .html source comparison path");
  assertOutputOutsideProject(project, output);
  assertOutputOutsideProject(revision, output);
  const before = await authoredProject(project),
    after = await authoredProject(revision);
  const paths = [...new Set([...before.names, ...after.names])].sort();
  const files: SourceChange[] = [],
    rows: SourceRow[][] = [];
  const budget = { bytes: 1024 * 1024, lines: 24000, cells: 1500000 };
  for (const path of paths) {
    const old = before.files.get(path),
      current = after.files.get(path);
    if (old && current?.equals(old)) continue;
    const result = fileDetails(path, before, after, budget);
    files.push({
      path,
      status: old ? (current ? "modified" : "removed") : "added",
      ...(old && { before: digest(old) }),
      ...(current && { after: digest(current) }),
      detail: result.detail,
    });
    rows.push(result.rows);
  }
  const baseSha256 = before.baseSha256,
    revisionSha256 = after.baseSha256;
  const html = sourcePage(baseSha256, revisionSha256, files, rows);
  return {
    schemaVersion: 1 as const,
    path: await publishFile(output, html),
    bytes: Buffer.byteLength(html),
    baseSha256,
    revisionSha256,
    unchanged: paths.length - files.length,
    digestOnly: files.filter((f) => f.detail.mode === "digest").length,
    files,
  };
}
