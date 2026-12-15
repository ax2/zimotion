import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { once } from "node:events";
import { createPreviewRenderer } from "../../browser/src/renderer.js";
import { createFrameClock, type ProgramInputs } from "../../core/src/clock.js";
import { objectWithKeys, integer } from "../../core/src/validation.js";
import { parseInputs } from "../../core/src/outputs.js";
import { selectSnapshot, type ProjectSnapshot } from "./project.js";
import {
  parameterSource,
  type InspectInputsOptions,
  type ProgramParameters,
} from "./parameters.js";
import { validateImage } from "./image.js";
import type { BrowserOptions } from "./preview.js";
import { AuthoringError } from "./diagnostics.js";

export interface TuningOptions extends InspectInputsOptions {
  readonly variant?: string;
  readonly frame?: number;
  readonly browser?: BrowserOptions;
  readonly signal?: AbortSignal;
  /** Defaults to 15 minutes without a client request. */
  readonly idleMs?: number;
}
export interface TuningModel extends ProgramParameters {
  readonly variant?: string;
  readonly frame: number;
}
export interface TuningFrame {
  readonly schemaVersion: 1;
  readonly variant?: string;
  readonly frame: number;
  readonly inputs: ProgramInputs;
}
export interface TuningSession {
  readonly schemaVersion: 1;
  /** Opaque capability URL. Keep it on the machine that started the session. */
  readonly url: string;
  readonly baseSha256: string;
  readonly closed: Promise<void>;
  close(): Promise<void>;
}

const bodyLimit = 2 * 1024 * 1024;
const local = "127.0.0.1";
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'self'; script-src 'self'; img-src blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
function send(
  response: ServerResponse,
  status: number,
  type: string,
  body: Buffer | string,
) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, {
    ...headers,
    "Content-Type": type,
    "Content-Length": Buffer.byteLength(body),
  });
  response.end(body);
}
const json = "application/json; charset=utf-8";
function fail(response: ServerResponse, status: number, message: string) {
  send(response, status, json, JSON.stringify({ schemaVersion: 1, message }));
}

async function receive(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) throw new TypeError("Expected bytes");
    length += chunk.length;
    if (length > bodyLimit)
      throw new RangeError("Parameter request exceeds 2 MiB");
    chunks.push(chunk);
  }
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
  );
}

function selectFrame(source: ProjectSnapshot, raw: unknown) {
  const value = objectWithKeys(
    raw,
    "frame",
    ["schemaVersion", "inputs", "frame"],
    ["variant"],
  );
  if (value.schemaVersion !== 1)
    throw new TypeError("Expected a v1 frame request");
  const frame = integer(value.frame, "frame", 0);
  const { variant } = value;
  const needsVariant =
    source.project.schemaVersion === 2 && !!source.project.outputs;
  if (needsVariant ? typeof variant !== "string" : variant !== undefined)
    throw new TypeError(
      "Use a declared output or omit variant if there are none",
    );
  const inputs = parseInputs(value.inputs);
  const { project } = selectSnapshot(source, {
    ...(Object.keys(inputs).length > 0 && { inputs }),
    ...(typeof variant === "string" && { variant }),
  });
  createFrameClock(project.fps, project.durationFrames).seek(frame);
  const key = JSON.stringify([
    variant,
    project.schemaVersion === 2 ? project.inputs : undefined,
  ]);
  return { project, key, frame };
}

function preview(source: ProjectSnapshot, browser: BrowserOptions) {
  let current: ReturnType<typeof selectFrame> | undefined;
  let renderer: Awaited<ReturnType<typeof createPreviewRenderer>> | undefined;
  let running: Promise<void> | undefined;
  async function capture(selected: ReturnType<typeof selectFrame>) {
    if (!renderer?.isConnected()) {
      await renderer?.close();
      renderer = await createPreviewRenderer(source.resources, browser);
    }
    if (current?.key !== selected.key) current = selected;
    const { project } = current;
    const png = await renderer.capture(project, selected.frame);
    validateImage(png, project.width, project.height);
    return png;
  }
  return {
    async respond(request: IncomingMessage, response: ServerResponse) {
      if (running) {
        fail(response, 409, "A frame is already being rendered");
        return;
      }
      const run = async () => {
        let selected: ReturnType<typeof selectFrame>;
        try {
          selected = selectFrame(source, await receive(request));
        } catch (error) {
          fail(
            response,
            400,
            error instanceof Error ? error.message : "Invalid frame",
          );
          return;
        }
        try {
          const bytes = await capture(selected);
          send(response, 200, "image/png", bytes);
        } catch (error) {
          fail(
            response,
            422,
            error instanceof Error ? error.message : "Cannot render this frame",
          );
        }
      };
      running = run();
      try {
        await running;
      } finally {
        running = undefined;
      }
    },
    async close() {
      try {
        await running;
      } finally {
        await renderer?.close();
      }
    },
  };
}

export async function startTuningSession(
  directory: string,
  options: TuningOptions = {},
): Promise<TuningSession> {
  options.signal?.throwIfAborted();
  const idleMs = integer(options.idleMs ?? 900000, "idleMs");
  if (idleMs > 2147483647)
    throw new RangeError("idleMs exceeds the timer limit");
  const { params, snapshot } = await parameterSource(directory, options);
  const active =
    snapshot.project.schemaVersion === 2
      ? snapshot.project.selectedOutput
      : undefined;
  const variant =
    options.variant === undefined
      ? (active ?? params.outputs[0]?.id)
      : options.variant;
  const spec = params.outputs.find((item) => item.id === variant);
  const frame =
    options.frame === undefined ? (spec?.frame ?? 0) : options.frame;
  const model: TuningModel = {
    ...params,
    frame,
    ...(variant !== undefined && { variant }),
  };
  // Validate the initial selection without executing any scene or listening.
  try {
    selectFrame(snapshot, {
      schemaVersion: 1,
      inputs: params.inputs,
      frame,
      variant,
    });
  } catch (error) {
    throw new AuthoringError(
      "PROGRAM_INPUT",
      "variant",
      String(error),
      "Use inputs to inspect output IDs and duration before opening the preview.",
      { cause: error },
    );
  }
  const assets = new Map<string, { body: Buffer | string; type: string }>();
  for (const [name, type] of [
    ["tune.html", "text/html"],
    ["tune.css", "text/css"],
    ["tune-client.js", "text/javascript"],
  ] as const) {
    assets.set(name === "tune.html" ? "" : name, {
      type: type + "; charset=utf-8",
      body: await readFile(new URL(name, import.meta.url)),
    });
  }
  assets.set("model.json", { type: json, body: JSON.stringify(model) });
  options.signal?.throwIfAborted();
  const prefix = "/" + randomBytes(32).toString("hex") + "/";
  const render = preview(snapshot, options.browser ?? {});
  let host = "",
    timer: NodeJS.Timeout | undefined,
    stopping = false;
  function refresh() {
    if (timer) clearTimeout(timer);
    if (!stopping) timer = setTimeout(stop, idleMs);
  }
  const server = createServer(
    { maxHeaderSize: 8192, headersTimeout: 10000, requestTimeout: 20000 },
    (request, response) => {
      const { method, url = "" } = request;
      if (
        stopping ||
        !host ||
        request.headers.host !== host ||
        !url.startsWith(prefix)
      ) {
        fail(response, 404, "Not found");
        return;
      }
      const path = url.slice(prefix.length);
      const asset = assets.get(path);
      if (asset && method === "GET") {
        refresh();
        send(response, 200, asset.type, asset.body);
        return;
      }
      if (path !== "frame" || method !== "POST") {
        fail(response, 404, "Not found");
        return;
      }
      if (
        request.headers.origin !== "http://" + host ||
        request.headers["content-type"] !== "application/json"
      ) {
        fail(response, 403, "Expected a same-origin JSON request");
        return;
      }
      const size = Number(request.headers["content-length"]);
      if (!Number.isSafeInteger(size) || size < 1 || size > bodyLimit) {
        fail(response, 413, "Expected a JSON request of at most 2 MiB");
        return;
      }
      refresh();
      void render
        .respond(request, response)
        .catch(() => fail(response, 500, "Could not process this frame"));
    },
  );
  server.maxConnections = 16;
  server.listen({ host: local, port: 0, exclusive: true });
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("Could not determine the local preview port");
  }
  host = local + ":" + address.port;

  function stop() {
    if (stopping) return;
    stopping = true;
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener("abort", stop);
    server.close();
    server.closeAllConnections();
  }
  const closed = once(server, "close")
    .then(() => {})
    .finally(async () => {
      stop();
      await render.close();
    });
  options.signal?.addEventListener("abort", stop, { once: true });
  if (options.signal?.aborted) {
    stop();
    await closed;
    options.signal.throwIfAborted();
  }
  refresh();
  return {
    schemaVersion: 1,
    url: "http://" + host + prefix,
    baseSha256: params.baseSha256,
    closed,
    close() {
      stop();
      return closed;
    },
  };
}
