import { openProject } from "../dist/packages/application/src/project.js";
import { createLayerTimeline } from "../dist/packages/core/src/project.js";

const [directory, value = "0", ...extra] = process.argv.slice(2);
if (!directory || extra.length || !/^\d+$/u.test(value))
  throw new Error("Usage: pnpm inspect:frame <project-directory> [frame]");
const { project } = openProject(directory);
const frame = Number(value);
const { shot, layers } = createLayerTimeline(project).seek(frame);
console.log(
  JSON.stringify(
    {
      schemaVersion: project.schemaVersion,
      frame,
      shot: shot.id,
      layers: layers.map(({ path, scene, context, clip }) => ({
        path,
        scene: scene.id,
        entry: scene.entry,
        frame: context.frame,
        durationFrames: context.durationFrames,
        clip,
      })),
    },
    null,
    2,
  ),
);
