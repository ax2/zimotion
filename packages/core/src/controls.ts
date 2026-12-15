import type { ProgramInputs } from "./clock.js";
import { integer, objectWithKeys } from "./validation.js";

interface ControlDisplay {
  readonly label?: string;
  readonly group?: string;
  readonly hint?: string;
}

export type InputControl = ControlDisplay &
  (
    | {
        readonly type: "text";
        readonly minLength?: number;
        readonly maxLength?: number;
      }
    | { readonly type: "color" | "toggle" }
    | {
        readonly type: "select";
        readonly options: readonly {
          readonly label: string;
          readonly value: number | string;
        }[];
      }
    | {
        readonly type: "number";
        readonly min?: number;
        readonly max?: number;
        readonly step?: number;
      }
    | {
        readonly type: "range";
        readonly min: number;
        readonly max: number;
        readonly step?: number;
      }
  );
export type InputControls = Readonly<Record<string, InputControl>>;

function label(value: unknown, path: string, max = 64) {
  if (typeof value !== "string" || !value.trim() || [...value].length > max)
    throw new TypeError(path + " must contain 1–" + max + " characters");
  return value;
}

function finite(value: unknown, path: string) {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new TypeError(path + " must be a finite number");
  return value;
}

// Use the declared origin. Decimal steps such as 0.1 can accumulate small
// rounding errors, but never let large magnitudes hide an entire step.
function onGrid(value: number, origin: number, step: number, path: string) {
  const intervals = (value - origin) / step;
  const distance = Math.abs(value - (origin + Math.round(intervals) * step));
  const margin =
    8 * Number.EPSILON * Math.max(Math.abs(origin), Math.abs(value), step);
  if (
    !Number.isFinite(intervals) ||
    !Number.isSafeInteger(Math.round(intervals)) ||
    !Number.isFinite(distance) ||
    margin >= step / 4
  )
    throw new RangeError(path + " has insufficient precision for this step");
  if (distance > margin)
    throw new RangeError(
      path + " must use steps of " + step + " from " + origin,
    );
}

function parseControl(
  spec: unknown,
  key: string,
  value: ProgramInputs[string],
): InputControl {
  const path = "controls." + key;
  if (
    !spec ||
    typeof spec !== "object" ||
    Array.isArray(spec) ||
    !("type" in spec)
  )
    throw new TypeError(path + " needs a control type");
  const { type } = spec;
  const common = ["label", "hint", "group"];
  const data = objectWithKeys(
    spec,
    path,
    ["type"],
    [
      ...common,
      ...(type === "number" || type === "range"
        ? ["min", "max", "step"]
        : type === "text"
          ? ["minLength", "maxLength"]
          : type === "select"
            ? ["options"]
            : []),
    ],
  );
  const labels: ControlDisplay = {
    ...(Object.hasOwn(data, "label") && {
      label: label(data.label, path + ".label"),
    }),
    ...(Object.hasOwn(data, "group") && {
      group: label(data.group, path + ".group"),
    }),
    ...(Object.hasOwn(data, "hint") && {
      hint: label(data.hint, path + ".hint", 256),
    }),
  };
  const field = "inputs." + key;
  switch (type) {
    case "text": {
      if (typeof value !== "string")
        throw new TypeError(field + " must be text");
      const min = Object.hasOwn(data, "minLength")
        ? integer(data.minLength, path + ".minLength", 0)
        : 0;
      const max = Object.hasOwn(data, "maxLength")
        ? integer(data.maxLength, path + ".maxLength", 0)
        : 4096;
      if (min > max || max > 4096)
        throw new RangeError(path + " needs 0 ≤ minLength ≤ maxLength ≤ 4096");
      const n = [...value].length;
      if (n < min || n > max)
        throw new RangeError(
          field + " needs " + min + "–" + max + " characters",
        );
      return {
        ...labels,
        type,
        ...(data.minLength !== undefined && { minLength: min }),
        ...(data.maxLength !== undefined && { maxLength: max }),
      };
    }
    case "toggle":
      if (typeof value !== "boolean")
        throw new TypeError(field + " must be boolean");
      return { ...labels, type };
    case "color":
      if (typeof value !== "string" || !/^#[0-9a-f]{6}$/iu.test(value))
        throw new TypeError(field + " must use #RRGGBB");
      return { ...labels, type };
    case "number":
    case "range": {
      const current = finite(value, field);
      const min = Object.hasOwn(data, "min")
        ? finite(data.min, path + ".min")
        : undefined;
      const max = Object.hasOwn(data, "max")
        ? finite(data.max, path + ".max")
        : undefined;
      if (
        min !== undefined &&
        max !== undefined &&
        (!(min < max) || !Number.isFinite(max - min))
      )
        throw new RangeError(path + " needs finite min < max");
      if (min !== undefined && current < min)
        throw new RangeError(field + " must be ≥ " + min);
      if (max !== undefined && current > max)
        throw new RangeError(field + " must be ≤ " + max);
      const step = Object.hasOwn(data, "step")
        ? finite(data.step, path + ".step")
        : undefined;
      if (step !== undefined) {
        if (!(step > 0)) throw new RangeError(path + ".step must be positive");
        onGrid(current, min ?? 0, step, field);
      }
      const shared = { ...labels, ...(step !== undefined && { step }) };
      if (type === "range") {
        if (min === undefined || max === undefined)
          throw new RangeError(path + " requires min and max");
        if (step !== undefined) onGrid(max, min, step, path + ".max");
        return { ...shared, type, min, max };
      }
      return {
        ...shared,
        type,
        ...(min !== undefined && { min }),
        ...(max !== undefined && { max }),
      };
    }
    case "select": {
      if (
        !Array.isArray(data.options) ||
        data.options.length < 2 ||
        data.options.length > 64
      )
        throw new TypeError(path + " needs 2–64 options");
      const seen = new Set<number | string>();
      const options = Array.from(data.options, (entry: unknown, i) => {
        const item = path + ".options[" + i + "]";
        const option = objectWithKeys(entry, item, ["label", "value"]);
        const v = option.value;
        if (
          typeof v !== typeof value ||
          !(
            (typeof v === "string" && [...v].length <= 4096) ||
            (typeof v === "number" && Number.isFinite(v))
          )
        )
          throw new TypeError(
            item + " needs a value of the declared number or string type",
          );
        if (seen.has(v)) throw new TypeError(item + " duplicates a value");
        seen.add(v);
        return Object.freeze({
          label: label(option.label, item + ".label"),
          value: v,
        });
      });
      if (typeof value === "boolean" || !seen.has(value))
        throw new TypeError(field + " must be one of the declared options");
      return { ...labels, type, options: Object.freeze(options) };
    }
    default:
      throw new TypeError(path + " has unsupported control type");
  }
}

/** Validate the controls AND their corresponding current program values. */
export function parseInputControls(
  raw: unknown,
  inputs: ProgramInputs,
): InputControls {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    (Object.getPrototypeOf(raw) !== Object.prototype &&
      Object.getPrototypeOf(raw) !== null)
  )
    throw new TypeError("controls must be a plain object");
  const controls: Record<string, InputControl> = Object.create(null);
  for (const [key, spec] of Object.entries(raw)) {
    if (!Object.hasOwn(inputs, key))
      throw new TypeError("Unknown input for controls." + key);
    controls[key] = Object.freeze(parseControl(spec, key, inputs[key]!));
  }
  return Object.freeze({ ...controls });
}
