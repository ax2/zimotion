import { assertFrameCount } from "./clock.js";

export function objectWithKeys(
  value: unknown,
  path: string,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(path + " must be an object");
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record))
    if (!required.includes(key) && !optional.includes(key))
      throw new TypeError(path + "." + key + " is not supported");
  for (const key of required)
    if (!Object.hasOwn(record, key))
      throw new TypeError(path + "." + key + " is required");
  return record;
}

export function integer(value: unknown, path: string, minimum = 1): number {
  if (typeof value !== "number")
    throw new RangeError(path + " must be a safe integer >= " + minimum);
  assertFrameCount(value, path, minimum);
  return value;
}

export function identifier(value: unknown, path: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(value))
    throw new TypeError(path + " is invalid");
  return value;
}
