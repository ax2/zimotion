import { readFile } from "node:fs/promises";
import {
  readProgramSource,
  reviseProgram,
} from "../../dist/packages/application/src/v1.js";

// Replay one reviewed agent edit. The source is never modified.
const [source, destination] = process.argv.slice(2);
if (!source || !destination)
  throw new Error("Expected a tide film project and a new directory");
const entry = "scenes/program.ts";
const {
  project,
  baseSha256,
  text: script,
} = await readProgramSource(source, entry);
if (
  project.schemaVersion !== 2 ||
  project.shots.length !== 3 ||
  project.shots.some((s) => s.scene !== "tide")
)
  throw new Error("Use the three-shot tide film from zimotion create");

const point = "function accent(studio: Studio, moment: Moment) {";
if (!script.includes(point))
  throw new Error("Expected the generated accent hook");
const koi = (
  await readFile(new URL("./golden-koi.ts", import.meta.url), "utf8")
).replaceAll("../../packages/application/templates/art/stage.js", "./stage.js");
const result = await reviseProgram(
  source,
  {
    schemaVersion: 1,
    baseSha256,
    files: [
      { path: "scenes/golden-koi.ts", text: koi },
      {
        path: entry,
        text:
          'import { leap } from "./golden-koi.js";\n' +
          script.replace(point, point + "\n  leap(studio, moment);"),
      },
    ],
  },
  destination,
);
console.log(
  JSON.stringify({
    project: result.directory,
    shot: "shot-2",
    frames: [90, 150, 190, 239],
  }),
);
