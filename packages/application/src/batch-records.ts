import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { extname } from "node:path";
import type { ProgramInputs } from "../../core/src/clock.js";
import { parseInputs } from "../../core/src/outputs.js";
import { parseInputControls } from "../../core/src/controls.js";
import { objectWithKeys } from "../../core/src/validation.js";
import type { ProjectSnapshot } from "./project.js";
import { authoredProject } from "./revision.js";
import { productionSpecs } from "./production.js";
import { AuthoringError } from "./diagnostics.js";
import {
  videoEncoding,
  type VideoEncoding,
} from "../../browser/src/video-encoding.js";

export interface BatchRow {
  readonly id?: string;
  readonly inputs: ProgramInputs;
}
export interface BatchRecords {
  readonly schemaVersion: 1;
  readonly rows: readonly BatchRow[];
}
export interface BatchCheckOptions extends VideoEncoding {
  readonly baseSha256?: string;
  readonly recordsSha256?: string;
  readonly variants?: readonly string[];
  readonly render?: boolean;
}
export interface BatchIssue {
  /** One-based data record number, excluding the header. */
  readonly row: number;
  readonly field: string;
  readonly message: string;
}
type ResolvedRow = { readonly id: string; readonly inputs: ProgramInputs };
type Cell = { value: string; quoted: boolean };
const maxBytes = 4 * 1024 * 1024;
const maxRows = 1000;
const maxOutputs = 4096;
function invalid(message: string, location = "records"): never {
  throw new AuthoringError(
    "BATCH_TABLE",
    location,
    message,
    "Use a UTF-8 .csv file with project input names or a v1 JSON table. Check the record and column names.",
  );
}

async function readRecords(records: string | BatchRecords) {
  if (typeof records !== "string") {
    const json = JSON.stringify(records);
    if (!json || Buffer.byteLength(json) > maxBytes)
      invalid("Expected a JSON table up to 4 MiB");
    // Inspect exactly the immutable bytes whose digest is returned to the caller.
    return {
      bytes: Buffer.from(json),
      csv: false,
      raw: JSON.parse(json) as unknown,
    };
  }
  const ext = extname(records).toLowerCase();
  if (ext !== ".json" && ext !== ".csv")
    invalid("Expected .json or .csv", records);
  const file = await open(records, "r");
  try {
    const stats = await file.stat();
    if (!stats.isFile() || stats.size > maxBytes)
      invalid("Expected a file of at most 4 MiB", records);
    const buf = Buffer.alloc(stats.size + 1);
    let used = 0;
    while (used < buf.length) {
      const { bytesRead } = await file.read(buf, used, buf.length - used, null);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used !== stats.size)
      invalid("The table changed while it was being read", records);
    const bytes = buf.subarray(0, used);
    try {
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const csv = ext === ".csv";
      const raw: unknown = csv ? content : JSON.parse(content);
      return { bytes, csv, raw };
    } catch (error) {
      invalid("Invalid UTF-8 or JSON: " + String(error), records);
    }
  } finally {
    await file.close();
  }
}

// A quoted empty string is an override. An unquoted empty cell is absent.
// Scan fields without splitting quoted newlines into new records.
function csvTable(text: string) {
  let i = 0;
  const table: Cell[][] = [];
  while (i < text.length) {
    if (table.length > maxRows) invalid("Expected at most 1000 data records");
    const fields: Cell[] = [];
    const issue = (m: string) =>
      invalid(
        m,
        "CSV record " + (table.length + 1) + " field " + (fields.length + 1),
      );
    while (true) {
      if (fields.length === 65) issue("At most 64 inputs and @id");
      const quoted = text[i] === '"';
      let value = "";
      if (quoted) {
        i++;
        let start = i;
        while (true) {
          const quote = text.indexOf('"', i);
          if (quote < 0) issue("Unclosed quote");
          value += text.slice(start, quote);
          if (value.length > 8192)
            issue("Field exceeds the input length limit");
          i = quote + 1;
          if (text[i] !== '"') break;
          value += '"';
          start = ++i;
        }
      } else {
        const start = i;
        for (
          ;
          i < text.length &&
          text[i] !== "," &&
          text[i] !== "\n" &&
          text[i] !== "\r";
          i++
        ) {
          if (text[i] === '"') issue("Quote in an unquoted field");
        }
        value = text.slice(start, i);
      }
      if (value.length > 8192) issue("Field exceeds the input length limit");
      fields.push({ value, quoted });
      if (i === text.length) break;
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "\n") {
        i++;
        break;
      }
      if (text[i] === "\r" && text[i + 1] === "\n") {
        i += 2;
        break;
      }
      issue("Expected comma, LF, CRLF or end of file");
    }
    table.push(fields);
  }
  return table;
}
function convert(cell: Cell, fallback: ProgramInputs[string]) {
  const v = cell.value;
  if (typeof fallback === "string") return v;
  if (typeof fallback === "boolean") {
    if (v === "true") return true;
    if (v === "false") return false;
    throw new TypeError("Use true or false");
  }
  const n = Number(v);
  if (
    !/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/u.test(v) ||
    !Number.isFinite(n) ||
    (Number.isInteger(n) && !Number.isSafeInteger(n)) ||
    (n === 0 && /[1-9]/u.test(v.split(/[eE]/u)[0]!))
  )
    throw new TypeError("Expected a finite decimal number in the safe range");
  return n;
}
function fromCsv(
  text: string,
  defaults: ProgramInputs,
  add: (issue: BatchIssue) => void,
) {
  const [fields, ...lines] = csvTable(text);
  if (!fields?.length) invalid("Missing CSV header");
  const names = fields.map((c) => c.value);
  if (new Set(names).size !== names.length) invalid("Duplicate column name");
  for (const name of names)
    if (name !== "@id" && !Object.hasOwn(defaults, name))
      invalid("Unknown input column: " + name.slice(0, 80), "CSV header");
  return {
    schemaVersion: 1,
    rows: lines.map((fields, index) => {
      const inputs: Record<string, ProgramInputs[string]> = Object.create(null);
      let id: string | undefined;
      if (fields.length !== names.length)
        add({
          row: index + 1,
          field: "record",
          message:
            "Expected " + names.length + " columns, received " + fields.length,
        });
      for (const [i, key] of names.entries()) {
        const cell = fields[i];
        if (!cell || (!cell.quoted && cell.value === "")) continue;
        if (key === "@id") {
          id = cell.value;
          continue;
        }
        try {
          inputs[key] = convert(cell, defaults[key]!);
        } catch (error) {
          add({ row: index + 1, field: key, message: String(error) });
        }
      }
      return { inputs, ...(id !== undefined && { id }) };
    }),
  };
}

export function batchRows(
  snapshot: ProjectSnapshot,
  raw: unknown,
  csv = false,
) {
  const { project } = snapshot;
  if (project.schemaVersion !== 2 || !project.outputs)
    invalid("Expected a v2 program with named outputs");
  const defaults: ProgramInputs = project.inputs ?? {};
  const issues: BatchIssue[] = [];
  let issueCount = 0;
  function add({ row, field, message }: BatchIssue) {
    issueCount++;
    if (issues.length < 50)
      issues.push({
        row,
        field: field.slice(0, 80),
        message: message.slice(0, 280),
      });
  }
  const source =
    csv && typeof raw === "string" ? fromCsv(raw, defaults, add) : raw;
  let records: unknown;
  try {
    const table = objectWithKeys(source, "records", ["schemaVersion", "rows"]);
    if (table.schemaVersion !== 1)
      throw new TypeError("Expected v1 batch records");
    records = table.rows;
  } catch (error) {
    invalid(String(error));
  }
  if (!Array.isArray(records) || !records.length || records.length > maxRows)
    invalid("Expected 1–1000 batch records");
  const seen = new Set<string>();
  const rows: ResolvedRow[] = Array.from(records, (item: unknown, i) => {
    const row = i + 1,
      generated = "row-" + String(row).padStart(4, "0");
    const inputs: Record<string, ProgramInputs[string]> = Object.create(null);
    let id = generated;
    try {
      const value = objectWithKeys(item, "record", ["inputs"], ["id"]);
      if (Object.hasOwn(value, "id")) {
        if (
          typeof value.id !== "string" ||
          !/^[a-z0-9][a-z0-9_-]{0,47}$/u.test(value.id) ||
          /^(?:con|aux|nul|prn|com[1-9]|lpt[1-9])$/u.test(value.id)
        )
          add({
            row,
            field: "@id",
            message: "Expected a portable lowercase record ID",
          });
        else id = value.id;
      }
      if (seen.has(id))
        add({ row, field: "@id", message: "Duplicate ID " + id });
      seen.add(id);
      const obj = value.inputs;
      if (
        !obj ||
        typeof obj !== "object" ||
        Array.isArray(obj) ||
        (Object.getPrototypeOf(obj) !== null &&
          Object.getPrototypeOf(obj) !== Object.prototype)
      )
        throw new TypeError("Expected an inputs object");
      const entries = Object.entries(obj);
      if (entries.length > 64)
        throw new RangeError("Expected at most 64 inputs");
      for (const [key, v] of entries) {
        try {
          const merged = parseInputs({ [key]: v }, defaults);
          if (project.controls && Object.hasOwn(project.controls, key))
            parseInputControls({ [key]: project.controls[key] }, merged);
          inputs[key] = merged[key]!;
        } catch (error) {
          add({ row, field: key, message: String(error) });
        }
      }
    } catch (error) {
      add({ row, field: "record", message: String(error) });
    }
    return { id, inputs: Object.freeze({ ...inputs }) };
  });
  return { rows, issues, issueCount };
}

export async function prepareBatch(
  directory: string,
  records: string | BatchRecords,
  options: BatchCheckOptions = {},
) {
  if (options.render !== undefined && typeof options.render !== "boolean")
    invalid("Expected a boolean render option");
  const { snapshot, baseSha256 } = await authoredProject(
    directory,
    options.baseSha256,
  );
  const specs = productionSpecs(snapshot, {
    ...(options.variants !== undefined && { variants: options.variants }),
  });
  const encoding = videoEncoding(
    options.crf,
    options.render === true && specs.some((spec) => spec.kind === "video"),
  );
  const { bytes, raw, csv } = await readRecords(records);
  const recordsSha256 = createHash("sha256").update(bytes).digest("hex");
  if (
    options.recordsSha256 !== undefined &&
    recordsSha256 !== options.recordsSha256
  )
    throw new AuthoringError(
      "RECORDS_STALE",
      "recordsSha256",
      "The records changed since review",
      "Run batch-check again and review the new data before submitting it.",
    );
  const { rows, issues, issueCount } = batchRows(snapshot, raw, csv);
  const total = specs.length * rows.length;
  if (total > maxOutputs)
    invalid("Select fewer than 4097 record and output combinations");
  const render = options.render ?? false;
  const videos = render
    ? rows.length * specs.filter((s) => s.kind === "video").length
    : 0;
  const frames = total - videos + videos * snapshot.project.durationFrames;
  if (!Number.isSafeInteger(frames)) invalid("Too many frames for one batch");
  const report = {
    schemaVersion: 1 as const,
    valid: issueCount === 0,
    baseSha256,
    recordsSha256,
    rows: rows.length,
    outputs: specs,
    render,
    ...encoding,
    total,
    images: total,
    videos,
    frames,
    issues,
    issueCount,
  };
  return { snapshot, rows, report };
}
export async function checkBatch(
  directory: string,
  records: string | BatchRecords,
  options: BatchCheckOptions = {},
) {
  return (await prepareBatch(directory, records, options)).report;
}
export type BatchCheck = Awaited<ReturnType<typeof checkBatch>>;
