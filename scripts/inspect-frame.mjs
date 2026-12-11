import { openProject } from "../dist/packages/application/src/project.js";
import { inspectFrame } from "../dist/packages/application/src/preview.js";

const [directory, value = "0", ...extra] = process.argv.slice(2);
if (!directory || extra.length || !/^\d+$/u.test(value))
  throw new Error("Usage: pnpm inspect:frame <project-directory> [frame]");
console.log(
  JSON.stringify(
    inspectFrame(openProject(directory).project, Number(value)),
    null,
    2,
  ),
);
