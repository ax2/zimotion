import { readFileSync } from "node:fs";
import cueMap from "../../core/src/cue-map-v1.schema.json" with { type: "json" };
import textPlacement from "../../core/src/text-placement-v1.schema.json" with { type: "json" };
import noiseField from "../../core/src/noise-field-v1.schema.json" with { type: "json" };
import lightOptions from "../../core/src/light-options-v1.schema.json" with { type: "json" };
import stageOptions from "../../core/src/stage-options-v1.schema.json" with { type: "json" };
import stageFraming from "../../core/src/stage-framing-v1.schema.json" with { type: "json" };
import environmentBands from "../../core/src/environment-bands-v1.schema.json" with { type: "json" };
import scalarMaterial from "../../core/src/material-v1.schema.json" with { type: "json" };
import surfaceInlay from "../../core/src/surface-inlay-v1.schema.json" with { type: "json" };
import { AuthoringError } from "./diagnostics.js";

// One allowlist for the in-browser loader, the TypeScript compiler and the
// assistant. Private runtime dependencies have no public reference entry.
const catalog = new Map<string, string | null>([
  ["scene", "TypeScript scene entry, HTML frame bridge and resource cleanup"],
  [
    "layout",
    "Responsive layout, safe margins, image clearance and text placement over one or more actual backgrounds",
  ],
  [
    "canvas",
    "Canvas scene entry, balanced multilingual text measurement, path typography, composition and timed captions",
  ],
  ["color", "Perceptual ramps, color interpolation and contrast ratios"],
  ["math3", "Vector types and three-dimensional arithmetic"],
  [
    "dynamics",
    "Springs, tileable and looping value noise, seeded particles, perspective cameras and projection",
  ],
  [
    "paths",
    "SVG, polylines and parametric curves, measured positions, partial traces and morphing",
  ],
  ["svg-path", null],
  [
    "geometry",
    "Parametric surfaces, measured ribbons, swept paths and sphere meshes",
  ],
  [
    "stage",
    "WebGL2 surfaces, brushed metals, clearcoat, programmable UV masks and relief, supersampling, perspective framing in a layout box, lighting, environment bands, reflection cards and shadows",
  ],
  ["stage-shaders", null],
  ["stage-depth", null],
  [
    "light",
    "Linear-light glow, directional streaks from highlights, exposure, grain, saturation and vignetting",
  ],
  ["assets", "Portable asset identifiers, manifest and URL validation"],
  ["media", "Declared image and font loading, image placement"],
  [
    "video",
    "Read verified local video frames by ordinal or timestamp, with rational playback, reverse, hold and looping",
  ],
  [
    "composite",
    "Animated layer transforms, blend modes, fades, slides, zooms, feathered wipes, irises and clocks",
  ],
  ["animation", "Keyframes with easing"],
  [
    "clock",
    "Rational frame rates, inputs, outputs, timed words, sound cues and retiming design frames to captions",
  ],
  ["motion", "Composable tracks, sequences, reverse, stagger and repetition"],
  ["validation", null],
]);
export const sdkModules = [...catalog.keys()];
export const sdkPrefix = "/@zimotion/v1/";
export const sdkFile = (stem: string, ext: ".d.ts" | ".js") =>
  new URL("../../core/src/" + stem + ext, import.meta.url);

export function getSceneSdk(modules?: readonly string[]) {
  const publicModules = Array.from(catalog).flatMap(([name, purpose]) =>
    purpose ? [{ name, importPath: sdkPrefix + name + ".js", purpose }] : [],
  );
  if (
    modules !== undefined &&
    (!Array.isArray(modules) ||
      modules.length < 1 ||
      modules.length > publicModules.length ||
      new Set(modules).size !== modules.length)
  )
    throw new AuthoringError(
      "SDK_MODULES",
      "modules",
      "Expected a nonempty list of unique public module names",
      "Run sdk without options to list the available modules.",
    );
  const declarations = new Map<string, string>();
  function add(name: string) {
    if (declarations.has(name)) return;
    if (typeof name !== "string" || !catalog.get(name))
      throw new AuthoringError(
        "SDK_MODULE",
        "modules",
        "Unknown or internal scene SDK module",
        "Run sdk and request a public name such as canvas or stage.",
      );
    const text = readFileSync(sdkFile(name, ".d.ts"), "utf8").replaceAll(
      "\r\n",
      "\n",
    );
    declarations.set(name, text);
    // TypeScript also emits import("./scene.js").TypeScriptScene in return types.
    for (const match of text.matchAll(/["']\.\/([a-z0-9-]+)\.js["']/gu))
      add(match[1]!);
  }
  for (const name of modules ?? []) add(name);
  return {
    schemaVersion: 1 as const,
    modules: publicModules.map((item) => ({
      ...item,
      ...(item.name === "layout" &&
        declarations.has(item.name) && {
          textPlacementSchema: structuredClone(textPlacement),
        }),
      ...(item.name === "light" &&
        declarations.has(item.name) && {
          lightOptionsSchema: structuredClone(lightOptions),
        }),
      ...(item.name === "dynamics" &&
        declarations.has(item.name) && {
          noiseFieldSchema: structuredClone(noiseField),
        }),
      ...(item.name === "clock" &&
        declarations.has(item.name) && {
          cueMapSchema: structuredClone(cueMap),
        }),
      ...(item.name === "stage" &&
        declarations.has(item.name) && {
          materialSchema: structuredClone(scalarMaterial),
          surfaceInlaySchema: structuredClone(surfaceInlay),
          stageOptionsSchema: structuredClone(stageOptions),
          stageFramingSchema: structuredClone(stageFraming),
          environmentBandsSchema: structuredClone(environmentBands),
        }),
      ...(declarations.has(item.name) && {
        declaration: declarations.get(item.name)!,
      }),
    })),
  };
}
