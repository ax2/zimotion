#!/usr/bin/env node
import { parseArgs } from "node:util";
import { resolve } from "node:path";
import {
  AuthoringError,
  diagnostic,
  initProject,
  checkProject,
  openProject,
  inspectFrame,
  previewProject,
  snapshotProject,
  startRenderJob,
  resumeRenderJob,
  waitForJob,
  cancelJob,
  jobStatus,
  exportProject,
  createCover,
  renderImage,
  buildCreativeProject,
  createOpenAIPlanningProvider,
  planToFile,
  readCreativeJson,
} from "../dist/packages/application/src/v1.js";
import commands from "../dist/packages/application/src/authoring-v1.schema.json" with { type: "json" };

const [operation = "help", ...args] = process.argv.slice(2);
const command = commands.oneOf.find(
  (item) => item.properties.operation.const === operation,
);
const browser = process.env.ZIMOTION_CHROMIUM
  ? { executablePath: process.env.ZIMOTION_CHROMIUM }
  : {};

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
  if (field.enum && !field.enum.includes(value))
    throw argumentError(
      "Expected " + key + " to be one of " + field.enum.join(", "),
    );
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
async function completed(directory) {
  const result = await waitForJob(directory);
  if (result.phase !== "succeeded")
    throw new AuthoringError(
      "JOB_" + result.phase.toUpperCase(),
      result.directory,
      result.diagnostic ?? "Job is " + result.phase,
      "Inspect the job with jobs status, resolve its diagnostic and run jobs resume.",
    );
  return result;
}
async function execute(v) {
  switch (operation) {
    case "init":
      return initProject(v.directory, v.template);
    case "plan": {
      const cancellation = new AbortController();
      const cancel = () => cancellation.abort();
      process.once("SIGINT", cancel);
      try {
        return await planToFile(
          await readCreativeJson(v.request),
          v.output,
          createOpenAIPlanningProvider(v.model),
          cancellation.signal,
        );
      } finally {
        process.removeListener("SIGINT", cancel);
      }
    }
    case "build":
      return buildCreativeProject(
        await readCreativeJson(v.plan),
        v.destination,
      );
    case "check":
      return checkProject(v.project, {
        target: v.target,
        frames: v.frames,
        browser,
      });
    case "inspect": {
      const { schemaVersion: projectVersion, ...info } = inspectFrame(
        openProject(v.project).project,
        v.frame ?? 0,
      );
      return { schemaVersion: 1, projectVersion, ...info };
    }
    case "snapshot":
      return snapshotProject(v.project, v.output, v.frame, browser);
    case "preview":
      return previewProject(v.project, v.output, {
        frames: v.frames,
        all: v.all,
        browser,
      });
    case "export":
      return exportProject(v.project, v.destination, v.include);
    case "render": {
      const result = await startRenderJob(
        v.project,
        v.output,
        v.workers,
        v.framesOnly,
      );
      return v.wait ? completed(result.directory) : result;
    }
    case "jobs":
      switch (v.action) {
        case "status":
          return jobStatus(v.directory);
        case "resume":
          return resumeRenderJob(v.directory);
        case "cancel":
          return cancelJob(v.directory);
        case "wait":
          return completed(v.directory);
      }
      break;
    case "cover":
      return {
        schemaVersion: 1,
        ...(await renderImage(createCover(v), v.output, 0, browser)),
      };
  }
  throw argumentError("Unknown operation");
}
let location = operation;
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
    location = resolve(
      values.project ??
        values.directory ??
        values.request ??
        values.plan ??
        values.output ??
        ".",
    );
    result = await execute(values);
  }
  console.log(JSON.stringify(result));
} catch (error) {
  const report = diagnostic(operation, error, location);
  console.error(JSON.stringify(report));
  process.exitCode = report.code === "CLI_USAGE" ? 2 : 1;
}
