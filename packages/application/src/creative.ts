import { objectWithKeys, integer } from "../../core/src/validation.js";
import { AuthoringError } from "./diagnostics.js";

export interface CreativeRequest {
  readonly schemaVersion: 1;
  readonly prompt: string;
  readonly seed?: string;
  readonly format: "landscape" | "portrait" | "square";
  readonly durationSeconds: number;
}

export interface CreativeShot {
  readonly kind: "opening" | "detail" | "closing";
  readonly durationSeconds: number;
  readonly title: string;
  readonly caption: string;
  readonly visual: string;
}

export interface CreativeOutline {
  readonly brief: {
    readonly title: string;
    readonly audience: string;
    readonly intent: string;
  };
  readonly assetPlan: {
    readonly motif: "aura" | "weave" | "orbit" | "bloom" | "tide";
    readonly palette: "amber" | "ultraviolet" | "jade";
    readonly direction: string;
  };
  readonly storyboard: readonly CreativeShot[];
}

export interface CreativePlan {
  readonly schemaVersion: 1;
  readonly request: CreativeRequest;
  readonly outline: CreativeOutline;
}

export interface CreativeProvider {
  generateOutline(
    request: CreativeRequest,
    signal?: AbortSignal,
  ): Promise<unknown>;
}

function invalid(location: string, reason: string): never {
  throw new AuthoringError(
    "CREATIVE_INPUT",
    location,
    reason,
    "Validate the field against creative-v1.schema.json and the storyboard timing rules.",
  );
}

function record(
  value: unknown,
  location: string,
  keys: readonly string[],
  optional: readonly string[] = [],
) {
  try {
    return objectWithKeys(value, location, keys, optional);
  } catch (error) {
    return invalid(location, (error as Error).message);
  }
}

function version(value: unknown, location: string): 1 {
  if (value !== 1) invalid(location, "Expected schemaVersion 1");
  return value;
}

function text(value: unknown, location: string, max: number, empty = false) {
  if (typeof value !== "string") invalid(location, "Expected text");
  const trimmed = value.trim();
  if ((!empty && !trimmed) || [...trimmed].length > max)
    invalid(
      location,
      "Expected " + (empty ? "0" : "1") + "–" + max + " characters",
    );
  return trimmed;
}

function choice<const T extends readonly string[]>(
  value: unknown,
  location: string,
  items: T,
): T[number] {
  if (typeof value !== "string" || !items.includes(value))
    invalid(location, "Expected one of " + items.join(", "));
  return value;
}

function seconds(value: unknown, location: string, min: number, max: number) {
  try {
    const result = integer(value, location, min);
    if (result <= max) return result;
  } catch (error) {
    return invalid(location, (error as Error).message);
  }
  return invalid(location, "Expected at most " + max + " seconds");
}

export function parseCreativeRequest(value: unknown): CreativeRequest {
  const request = record(
    value,
    "request",
    ["schemaVersion", "prompt", "format", "durationSeconds"],
    ["seed"],
  );
  return Object.freeze({
    schemaVersion: version(request.schemaVersion, "request.schemaVersion"),
    prompt: text(request.prompt, "request.prompt", 4000),
    ...(Object.hasOwn(request, "seed")
      ? { seed: text(request.seed, "request.seed", 128) }
      : {}),
    format: choice(request.format, "request.format", [
      "landscape",
      "portrait",
      "square",
    ]),
    durationSeconds: seconds(
      request.durationSeconds,
      "request.durationSeconds",
      6,
      60,
    ),
  });
}

function parseOutline(
  value: unknown,
  request: CreativeRequest,
): CreativeOutline {
  const outline = record(value, "outline", [
    "brief",
    "assetPlan",
    "storyboard",
  ]);
  const brief = record(outline.brief, "outline.brief", [
    "title",
    "audience",
    "intent",
  ]);
  const title = text(brief.title, "outline.brief.title", 32);
  const asset = record(outline.assetPlan, "outline.assetPlan", [
    "motif",
    "palette",
    "direction",
  ]);
  const shots = outline.storyboard;
  if (!Array.isArray(shots) || shots.length < 2 || shots.length > 8)
    invalid("outline.storyboard", "Expected 2–8 shots");
  const storyboard = Array.from(shots, (item, index): CreativeShot => {
    const path = "outline.storyboard[" + index + "]";
    const shot = record(item, path, [
      "kind",
      "durationSeconds",
      "title",
      "caption",
      "visual",
    ]);
    const kind =
      index === 0
        ? "opening"
        : index === shots.length - 1
          ? "closing"
          : "detail";
    if (shot.kind !== kind) invalid(path + ".kind", "Expected " + kind);
    const silent =
      (asset.motif === "bloom" || asset.motif === "tide") &&
      kind !== "closing" &&
      shot.title === "" &&
      shot.caption === "";
    const headline = text(shot.title, path + ".title", 32, silent);
    if (kind === "closing" && headline !== title)
      invalid(
        path + ".title",
        "The closing headline must match the brief title",
      );
    return {
      kind,
      durationSeconds: seconds(
        shot.durationSeconds,
        path + ".durationSeconds",
        2,
        58,
      ),
      title: headline,
      caption: text(shot.caption, path + ".caption", 64, true),
      visual: text(shot.visual, path + ".visual", 360),
    };
  });
  if (
    storyboard.reduce((sum, shot) => sum + shot.durationSeconds, 0) !==
    request.durationSeconds
  )
    invalid(
      "outline.storyboard",
      "Shot durations must add up to " + request.durationSeconds + " seconds",
    );
  return {
    brief: {
      title,
      audience: text(brief.audience, "outline.brief.audience", 240),
      intent: text(brief.intent, "outline.brief.intent", 360),
    },
    assetPlan: {
      motif: choice(asset.motif, "outline.assetPlan.motif", [
        "aura",
        "weave",
        "orbit",
        "bloom",
        "tide",
      ]),
      palette: choice(asset.palette, "outline.assetPlan.palette", [
        "amber",
        "ultraviolet",
        "jade",
      ]),
      direction: text(asset.direction, "outline.assetPlan.direction", 360),
    },
    storyboard,
  };
}

export function parseCreativePlan(value: unknown): CreativePlan {
  const plan = record(value, "plan", ["schemaVersion", "request", "outline"]);
  const schemaVersion = version(plan.schemaVersion, "plan.schemaVersion");
  const request = parseCreativeRequest(plan.request);
  return {
    schemaVersion,
    request,
    outline: parseOutline(plan.outline, request),
  };
}

export function assertPlanningActive(signal?: AbortSignal) {
  if (signal?.aborted)
    throw new AuthoringError(
      "CREATIVE_CANCELLED",
      "provider",
      "Planning was cancelled",
      "Start a new planning request when ready.",
    );
}

export async function createCreativePlan(
  value: unknown,
  provider: CreativeProvider,
  signal?: AbortSignal,
): Promise<CreativePlan> {
  const request = parseCreativeRequest(value);
  assertPlanningActive(signal);
  const outline = await provider.generateOutline(request, signal);
  assertPlanningActive(signal);
  return { schemaVersion: 1, request, outline: parseOutline(outline, request) };
}
