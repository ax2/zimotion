import { parseArgs } from "node:util";
import { openProject } from "../dist/packages/application/src/project.js";
import { createCover } from "../dist/packages/application/src/cover.js";
import { renderImage } from "../dist/packages/application/src/image.js";
import { browserOptions } from "./fixtures.mjs";

const [mode, ...args] = process.argv.slice(2);
let snapshot,
  output,
  frame = 0;
if (mode === "project") {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { frame: { type: "string", default: "0" } },
  });
  if (positionals.length !== 2 || !/^\d+$/u.test(values.frame))
    throw new Error(
      "Usage: pnpm image <project-directory> <output.png> [--frame N]",
    );
  frame = Number(values.frame);
  snapshot = openProject(positionals[0]);
  output = positionals[1];
} else if (mode === "cover") {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      title: { type: "string" },
      subtitle: { type: "string" },
      style: { type: "string" },
      effect: { type: "string" },
      format: { type: "string" },
      seed: { type: "string" },
    },
  });
  if (positionals.length !== 1 || !values.title)
    throw new Error(
      "Usage: pnpm cover <output.png> --title TEXT [--subtitle TEXT] [--style editorial|blueprint|ink|bloom|tide] [--effect none|grain|halftone|glow] [--format wide|square] [--seed TEXT]",
    );
  snapshot = createCover(values);
  output = positionals[0];
} else throw new Error("Expected project or cover");
console.log(
  JSON.stringify(
    await renderImage(snapshot, output, frame, browserOptions()),
    null,
    2,
  ),
);
