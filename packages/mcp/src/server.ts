import { readFile } from "node:fs/promises";
import { McpServer, fromJsonSchema } from "@modelcontextprotocol/server";
import {
  AuthoringError,
  buildCreativeProject,
  cancelJob,
  checkProject,
  createCover,
  diagnostic,
  exportProject,
  initProject,
  inspectFrame,
  jobStatus,
  openProject,
  previewProject,
  renderImage,
  resumeRenderJob,
  snapshotProject,
  startRenderJob,
} from "../../application/src/v1.js";
import type {
  BrowserOptions,
  CoverOptions,
  CreativePlan,
  Template,
} from "../../application/src/v1.js";
import authoring from "../../application/src/authoring-v1.schema.json" with { type: "json" };
import creative from "../../application/src/creative-v1.schema.json" with { type: "json" };
import type { openWorkspace } from "./workspace.js";

type JsonSchema = Parameters<typeof fromJsonSchema>[0];
type Operation =
  (typeof authoring.oneOf)[number]["properties"]["operation"]["const"];

function authoringInput(operation: Operation, omit: readonly string[] = []) {
  const spec = authoring.oneOf.find(
    (item) => item.properties.operation.const === operation,
  )!;
  const reserved = new Set(["operation", "schemaVersion", ...omit]);
  const properties = Object.fromEntries(
    Object.entries(spec.properties)
      .filter(([name, value]) => !reserved.has(name) && value !== undefined)
      .map(([name, value]) => {
        const schema: Record<string, unknown> = { ...value };
        delete schema["x-flag"];
        return [name, schema];
      }),
  );
  return {
    type: "object" as const,
    additionalProperties: false,
    properties,
    required: spec.required.filter((key) => !reserved.has(key)),
  };
}

const preview = authoringInput("preview", ["all"]);
const check = authoringInput("check");
const build = authoringInput("build");
const frameLimit = 16;
const imageLimit = 4 * 1024 * 1024;
const jobs = "render-jobs";

type RelativeProject = { project: string };
type PreviewRequest = RelativeProject & { output: string; frames: number[] };
type SnapshotRequest = RelativeProject & { output: string; frame?: number };
type CheckRequest = RelativeProject & {
  target?: "video" | "image";
  frames?: number[];
};

function result(value: Record<string, unknown>) {
  return {
    structuredContent: value,
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
  };
}

async function imageResult<T extends { path: string; bytes: number }>(
  value: T,
) {
  const payload = result({ ...value });
  if (value.bytes > imageLimit) return payload;
  const png = await readFile(value.path);
  return {
    structuredContent: payload.structuredContent,
    content: [
      ...payload.content,
      {
        type: "image" as const,
        mimeType: "image/png",
        data: png.toString("base64"),
      },
    ],
  };
}

export function createLocalMcpServer(
  path: Awaited<ReturnType<typeof openWorkspace>>,
  browser: BrowserOptions = {},
) {
  const server = new McpServer(
    { name: "zimotion", version: "0.1.0" },
    {
      supportedProtocolVersions: ["2026-07-28", "2025-11-25"],
      instructions:
        "Use workspace-relative paths with / separators. Build a v1 creative plan or open a ZiMotion project, inspect representative PNG frames before delivery, and use the render job id to check longer renders. Local outputs include their absolute paths.",
    },
  );

  function tool<Args extends object>(
    name: string,
    description: string,
    schema: JsonSchema,
    readOnly: boolean,
    execute: (input: Args) => Promise<Awaited<ReturnType<typeof imageResult>>>,
  ) {
    server.registerTool(
      name,
      {
        description,
        inputSchema: fromJsonSchema<Args>(schema),
        annotations: { readOnlyHint: readOnly, openWorldHint: false },
      },
      async (input) => {
        try {
          return await execute(input);
        } catch (error) {
          return {
            ...result(diagnostic(name, error, "workspace")),
            isError: true,
          };
        }
      },
    );
  }

  tool<{ directory: string; template?: Template }>(
    "zimotion_init",
    "Create an editable mixed, HTML, or TypeScript starter project.",
    authoringInput("init"),
    false,
    async ({ directory, template }) =>
      result(await initProject(await path(directory, true), template)),
  );

  tool<{ destination: string; plan: CreativePlan }>(
    "zimotion_build",
    "Build an editable project from an inline v1 brief, asset plan, and storyboard. Shot durations must sum to the requested duration. Review the rendered frames before delivery. To edit a shot, revise the plan and build to a new directory.",
    {
      ...build,
      $schema: creative.$schema,
      $defs: creative.$defs,
      properties: {
        ...build.properties,
        plan: {
          type: "object",
          additionalProperties: false,
          required: creative.required,
          properties: creative.properties,
        },
      },
    },
    false,
    async ({ plan, destination }) =>
      result(await buildCreativeProject(plan, await path(destination, true))),
  );

  tool<CheckRequest>(
    "zimotion_check",
    "Validate an existing project for video or image and optionally test selected frames.",
    {
      ...check,
      properties: {
        ...check.properties,
        frames: { ...check.properties.frames, maxItems: frameLimit },
      },
    },
    true,
    async ({ project, frames, target }) =>
      result(
        await checkProject(await path(project), {
          ...(frames && { frames }),
          ...(target && { target }),
          browser,
        }),
      ),
  );

  tool<RelativeProject & { frame?: number }>(
    "zimotion_inspect",
    "Identify the shot, source frames, and visible layers at a project frame.",
    authoringInput("inspect"),
    true,
    async ({ project, frame }) => {
      const { schemaVersion: projectVersion, ...report } = inspectFrame(
        openProject(await path(project)).project,
        frame ?? 0,
      );
      return result({ schemaVersion: 1, projectVersion, ...report });
    },
  );

  tool<PreviewRequest>(
    "zimotion_preview",
    "Render up to 16 explicitly selected frames and an offline review page.",
    {
      ...preview,
      properties: {
        ...preview.properties,
        frames: { ...preview.properties.frames, maxItems: frameLimit },
      },
      required: [...preview.required, "frames"],
    },
    false,
    async ({ project, output, frames }) =>
      result(
        await previewProject(await path(project), await path(output, true), {
          frames,
          browser,
        }),
      ),
  );

  tool<SnapshotRequest>(
    "zimotion_snapshot",
    "Export a PNG of a project frame. An image of up to 4 MiB is also returned for visual review.",
    authoringInput("snapshot"),
    false,
    async ({ project, output, frame }) =>
      imageResult(
        await snapshotProject(
          await path(project),
          await path(output, true),
          frame,
          browser,
        ),
      ),
  );

  tool<CoverOptions & { output: string }>(
    "zimotion_cover",
    "Create a wide or square WeChat cover with editable title, style and effect.",
    authoringInput("cover"),
    false,
    async ({ output, ...cover }) =>
      imageResult({
        schemaVersion: 1,
        ...(await renderImage(
          createCover(cover),
          await path(output, true),
          0,
          browser,
        )),
      }),
  );

  tool<RelativeProject & { destination: string; include?: string[] }>(
    "zimotion_export",
    "Export a portable, editable source project into a new directory.",
    authoringInput("export"),
    false,
    async ({ project, destination, include }) =>
      result(
        await exportProject(
          await path(project),
          await path(destination, true),
          include,
        ),
      ),
  );

  tool<RelativeProject & { workers?: number; framesOnly?: boolean }>(
    "zimotion_render",
    "Start a detached video or frames-only job. Use its id with zimotion_job to track it, then read the verified output from the succeeded status.",
    authoringInput("render", ["output", "wait"]),
    false,
    async ({ project, framesOnly, workers }) =>
      result({
        ...(await startRenderJob(
          await path(project),
          await path(jobs, true),
          workers,
          framesOnly,
        )),
      }),
  );

  tool<{ action: "status" | "cancel" | "resume"; id: string }>(
    "zimotion_job",
    "Check status, cancel, or resume a ZiMotion render started in this workspace. Use the id returned by zimotion_render.",
    {
      type: "object",
      additionalProperties: false,
      required: ["id", "action"],
      properties: {
        action: { enum: ["status", "cancel", "resume"] },
        id: {
          type: "string",
          pattern:
            "^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$",
        },
      },
    },
    false,
    async ({ action, id }) => {
      const directory = await path(`${jobs}/job-${id}`);
      await path(`${jobs}/job-${id}/job.json`);
      const status = jobStatus(directory);
      if (status.id !== id)
        throw new AuthoringError(
          "JOB_ID",
          id,
          "The render job directory does not match its recorded id",
          "Use the id returned when the render was submitted.",
        );
      if (action === "status") return result({ ...status });
      if (action === "cancel") return result({ ...cancelJob(directory) });
      await path(`${jobs}/job-${id}/snapshot.json`);
      return result({ ...(await resumeRenderJob(directory)) });
    },
  );

  return server;
}
