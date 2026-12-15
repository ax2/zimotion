import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve, basename } from "node:path";
import { PNG } from "pngjs";
import { objectWithKeys } from "../../core/src/validation.js";
import { parseInputs } from "../../core/src/outputs.js";
import type { ProgramInputs, ProjectOutput } from "../../core/src/clock.js";
import { AuthoringError } from "./diagnostics.js";
import { assertOutputOutsideProject, parseJson, publishFile } from "./files.js";
import { authoredProject } from "./revision.js";
import { selectSnapshot } from "./project.js";
import { productionSpecs } from "./production.js";
import {
  captureFrames,
  selectedFrames,
  type BrowserOptions,
} from "./preview.js";
import { difference } from "./quality.js";
import { proofSheet } from "./thumbnail.js";
import schema from "./choices-v1.schema.json" with { type: "json" };

export interface InputChoice {
  readonly label: string;
  readonly inputs: ProgramInputs;
}
export interface ProgramChoices {
  readonly schemaVersion: 1;
  readonly choices: readonly InputChoice[];
}
export interface ExploreOptions {
  readonly variants?: readonly string[];
  readonly frames?: readonly number[];
  readonly browser?: BrowserOptions;
  readonly baseSha256?: string;
}

export function parseProgramChoices(value: unknown): ProgramChoices {
  try {
    const { schemaVersion, choices } = objectWithKeys(
      value,
      "explore",
      schema.required,
    );
    const list = schema.properties.choices;
    if (
      schemaVersion !== 1 ||
      !Array.isArray(choices) ||
      choices.length < list.minItems ||
      choices.length > list.maxItems
    )
      throw new TypeError("Expected v1 with 2–12 choices");
    const labels = new Set<string>();
    const items = Array.from(choices, (choice, i) => {
      const { label, inputs } = objectWithKeys(
        choice,
        "choices[" + i + "]",
        list.items.required,
      );
      if (
        typeof label !== "string" ||
        !/[^\p{White_Space}\p{Default_Ignorable_Code_Point}]/u.test(label) ||
        /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(label) ||
        [...label].length > list.items.properties.label.maxLength
      )
        throw new TypeError("Use a label of 1–64 visible characters");
      const key = label.trim().normalize("NFC");
      if (labels.has(key)) throw new TypeError("Use distinct labels");
      labels.add(key);
      return { label: key, inputs: parseInputs(inputs) };
    });
    return { schemaVersion: 1, choices: items };
  } catch (error) {
    throw new AuthoringError(
      "CHOICES_INVALID",
      "choices",
      String(error),
      "Provide 2–12 uniquely labelled input sets. The first is the pixel reference.",
      { cause: error },
    );
  }
}

export async function readProgramChoices(path: string) {
  return parseProgramChoices(parseJson(await readFile(path), path));
}

type Candidate = InputChoice & { index: number; data: string };
export interface ChoiceSample extends ProjectOutput {
  readonly number: number;
  readonly choice: number;
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly changedPixels: number;
  readonly maxChannelDelta: number;
}
const digits = (n: number) => String(n).padStart(2, "0");

async function page(
  choices: Candidate[],
  samples: ChoiceSample[],
  baseSha256: string,
) {
  const template = (
    await readFile(new URL("./explore.html", import.meta.url), "utf8")
  ).replaceAll("\r\n", "\n");
  const code = template.match(/<script>([\s\S]*?)<\/script>/u)?.[1];
  if (!code) throw new Error("Missing comparison controls");
  const hash = createHash("sha256").update(code).digest("base64");
  const data = JSON.stringify({
    baseSha256,
    choices: choices.map((c) => ({ ...c, data: basename(c.data) })),
    samples: samples.map((s) => ({ ...s, path: basename(s.path) })),
  })
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll("&", "\\u0026");
  return template
    .replace("__SCRIPT_DIGEST__", hash)
    .replace("__PROOF_DATA__", () => data);
}

export async function exploreProject(
  directory: string,
  choices: ProgramChoices,
  output: string,
  options: ExploreOptions = {},
) {
  assertOutputOutsideProject(directory, output);
  const selected = parseProgramChoices(choices).choices;
  const { snapshot, baseSha256 } = await authoredProject(
    directory,
    options.baseSha256,
  );
  const specs = productionSpecs(snapshot, options);
  const project = snapshot.project;
  if (
    project.schemaVersion !== 2 ||
    !project.inputs ||
    !Object.keys(project.inputs).length
  )
    throw new AuthoringError(
      "PROGRAM_INPUT",
      "inputs",
      "No adjustable inputs",
      "Declare inputs on your v2 program and use them in the scene.",
    );
  if (
    options.frames !== undefined &&
    (!Array.isArray(options.frames) ||
      !options.frames.length ||
      options.frames.length > 24)
  )
    throw new RangeError("Select 1–24 global frames");
  const frames = options.frames && selectedFrames(project, options.frames);
  const targets = specs.map((spec) => ({
    spec,
    frames: frames ?? [spec.frame],
  }));
  const slots = targets.flatMap((target) =>
    target.frames.flatMap(() => selected.map(() => target.spec)),
  );
  if (slots.length > 24)
    throw new AuthoringError(
      "EXPLORE_LIMIT",
      "choices",
      "More than 24 samples",
      "Reduce the number of choices, outputs or frames.",
    );
  // Select every combination before writing files or starting a browser.
  const plans = selected.map(({ label, inputs }) => {
    const source = selectSnapshot(snapshot, { inputs });
    const jobs = targets.map(({ spec, frames }) => ({
      spec,
      frames,
      snapshot: selectSnapshot(source, { variant: spec.id }),
    }));
    return { label, inputs: parseInputs(inputs, project.inputs), jobs };
  });
  const root = resolve(output);
  await mkdir(root, { recursive: true });
  const run = await mkdtemp(join(root, "explore-"));
  try {
    const sheet = proofSheet(slots, plans.length);
    const candidates: Candidate[] = [],
      samples: ChoiceSample[] = [];
    let chromiumVersion = "";
    for (const [index, plan] of plans.entries()) {
      const data = join(run, "inputs-" + digits(index + 1) + ".json");
      await publishFile(data, JSON.stringify(plan.inputs, null, 2) + "\n");
      candidates.push({
        index: index + 1,
        data,
        label: plan.label,
        inputs: plan.inputs,
      });
      let slot = 0;
      for (const job of plan.jobs) {
        chromiumVersion = await captureFrames(
          job.snapshot,
          job.frames,
          options.browser ?? {},
          async (frame, png) => {
            const base = slot++ * plans.length;
            const n = base + index + 1;
            const path = join(run, "proof-" + digits(n) + ".png");
            const image = PNG.sync.read(png);
            const pixels =
              index === 0
                ? { changedPixels: 0, maxChannelDelta: 0 }
                : difference(
                    PNG.sync.read(await readFile(samples[base]!.path)).data,
                    image.data,
                  );
            await publishFile(path, png);
            sheet.add(n - 1, image);
            samples[n - 1] = {
              ...job.spec,
              frame,
              number: n,
              choice: index + 1,
              path,
              bytes: png.length,
              sha256: createHash("sha256").update(png).digest("hex"),
              ...pixels,
            };
          },
        );
      }
    }
    const report = join(run, "explore.json");
    const receipt = {
      schemaVersion: 1 as const,
      directory: run,
      report,
      page: join(run, "index.html"),
      sheet: join(run, "overview.png"),
      baseSha256,
      chromiumVersion,
      choices: candidates,
      samples,
    };
    await publishFile(receipt.sheet, sheet.bytes());
    await publishFile(
      receipt.page,
      await page(candidates, samples, baseSha256),
    );
    await publishFile(report, JSON.stringify(receipt, null, 2) + "\n");
    return receipt;
  } catch (error) {
    await rm(run, { recursive: true, force: true });
    throw error;
  }
}
