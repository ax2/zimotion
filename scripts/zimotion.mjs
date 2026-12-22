#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import {
  AuthoringError,
  diagnostic,
} from "../dist/packages/application/src/v1.js";
import { executeAuthoring } from "./authoring.mjs";
import commands from "../dist/packages/application/src/authoring-v1.schema.json" with { type: "json" };

const [operation = "help", ...args] = process.argv.slice(2);
const command = commands.oneOf.find(
  (item) => item.properties.operation.const === operation,
);

function flags(spec) {
  const positional = spec["x-positionals"];
  return Object.entries(spec.properties).filter(
    ([key]) => !["operation", "schemaVersion", ...positional].includes(key),
  );
}
function usage(spec) {
  const tokens = [
    spec.properties.operation.const,
    ...spec["x-positionals"].map((key) => "<" + key + ">"),
  ];
  for (const [key, field] of flags(spec)) {
    const name = "--" + (field["x-flag"] ?? key);
    const value =
      field.enum?.join("|") ?? (field.type === "array" ? "VALUE ..." : "VALUE");
    const token = field.type === "boolean" ? name : name + " " + value;
    tokens.push(spec.required.includes(key) ? token : "[" + token + "]");
  }
  return "zimotion " + tokens.join(" ");
}
function argumentError(message) {
  return new AuthoringError(
    "CLI_USAGE",
    operation,
    message,
    command ? usage(command) : "Run zimotion help to list commands.",
  );
}
function fieldValue(key, field, value) {
  if (field.type === "array")
    return value.map((item) => fieldValue(key, field.items, item));
  if (field.type === "integer") {
    if (!/^\d+$/u.test(value) || !Number.isSafeInteger(Number(value)))
      throw argumentError(key + " requires a non-negative safe integer");
    value = Number(value);
  }
  if (field.type === "number") {
    if (
      !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[Ee][+-]?\d+)?$/u.test(value) ||
      !Number.isFinite(Number(value))
    )
      throw argumentError(key + " requires a finite decimal number");
    value = Number(value);
  }
  if (field.enum && !field.enum.includes(value))
    throw argumentError(
      "Expected " + key + " to be one of " + field.enum.join(", "),
    );
  if (field.maxLength && [...value].length > field.maxLength)
    throw argumentError(key + " exceeds " + field.maxLength + " characters");
  if (field.minLength && value.length < field.minLength)
    throw argumentError(key + " requires a value");
  return value;
}
function parse(spec) {
  const options = {};
  for (const [key, field] of flags(spec))
    options[field["x-flag"] ?? key] = {
      type: field.type === "boolean" ? "boolean" : "string",
      multiple: field.type === "array",
    };
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options });
  } catch (error) {
    throw argumentError(error.message);
  }
  const positional = spec["x-positionals"];
  if (parsed.positionals.length !== positional.length)
    throw argumentError(
      "Expected " + positional.length + " positional argument(s)",
    );
  const values = Object.fromEntries(
    positional.map((key, i) => [
      key,
      fieldValue(key, spec.properties[key], parsed.positionals[i]),
    ]),
  );
  for (const [key, field] of flags(spec)) {
    const value = parsed.values[field["x-flag"] ?? key];
    if (value !== undefined) values[key] = fieldValue(key, field, value);
    else if (spec.required.includes(key))
      throw argumentError("Missing --" + key);
  }
  if (values.all && values.frames)
    throw argumentError("Choose --all or repeated --frame");
  return values;
}
let location = operation;
let calls;
const receipt = (output) => (calls ? { ...output, usage: calls } : output);
try {
  let result;
  if (
    operation === "help" ||
    operation === "--help" ||
    (command && args.length === 1 && args[0] === "--help")
  ) {
    result = {
      schemaVersion: 1,
      commands: (command ? [command] : commands.oneOf).map(usage),
    };
  } else {
    if (!command) throw argumentError("Unknown operation: " + operation);
    const values = parse(command);
    if (values.usage) calls = [];
    location = resolve(
      values.project ??
        values.directory ??
        values.request ??
        values.plan ??
        values.output ??
        ".",
    );
    result = await executeAuthoring(
      operation,
      values,
      calls ? { onUsage: (entry) => calls.push(entry) } : {},
    );
  }
  console.log(JSON.stringify(receipt(result)));
  if (operation === "batch-check" && !result.valid) process.exitCode = 1;
} catch (error) {
  const report = diagnostic(operation, error, location);
  console.error(JSON.stringify(receipt(report)));
  process.exitCode = report.code === "CLI_USAGE" ? 2 : 1;
}
