import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { arch, hostname, platform, release } from "node:os";
import { join } from "node:path";

import type { Project } from "../../core/src/project.js";
import type { Resources } from "../../browser/src/renderer.js";
import type { FrameCheckpoints } from "./render.js";

const checkpointVersion = 1;
const checksumBytes = 32;
const pngSignature = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function digest(body: string | Buffer) {
  return createHash("sha256").update(body).digest();
}

function isPng(bytes: Buffer) {
  return (
    bytes.length > pngSignature.length &&
    bytes.subarray(0, pngSignature.length).equals(pngSignature)
  );
}

async function runtimeDigests() {
  const directories = ["../../core/src/", "../../browser/src/", "./"];
  const groups = await Promise.all(
    directories.map(async (directory) => {
      const url = new URL(directory, import.meta.url);
      const names = (await readdir(url))
        .filter((name) => name.endsWith(".js"))
        .sort();
      return await Promise.all(
        names.map(async (name) => [
          directory + name,
          digest(await readFile(new URL(name, url))).toString("hex"),
        ]),
      );
    }),
  );
  return groups.flat();
}

export async function createCheckpointId(
  project: Project,
  resources: Resources,
  {
    chromiumVersion,
    executablePath,
    epoch,
  }: {
    chromiumVersion: string;
    executablePath?: string | undefined;
    epoch?: string | undefined;
  },
) {
  const declared = [...resources.keys()].sort().map((path) => {
    const { contentType, body } = resources.get(path)!;
    return [path, contentType, digest(body).toString("hex")];
  });
  return digest(
    JSON.stringify({
      version: checkpointVersion,
      project,
      declared,
      runtime: await runtimeDigests(),
      environment: {
        host: hostname(),
        platform: platform(),
        arch: arch(),
        release: release(),
        node: process.versions.node,
        chromiumVersion,
        executablePath,
        display: process.env.DISPLAY,
        lang: process.env.LANG,
        epoch,
      },
    }),
  ).toString("hex");
}

export async function openFrameCheckpoints(
  root: string,
  id: string,
): Promise<FrameCheckpoints> {
  if (id.length !== 64 || /[^0-9a-f]/u.test(id))
    throw new TypeError("Expected a SHA-256 checkpoint ID");
  const directory = join(root, id);
  await mkdir(directory, { recursive: true });

  function file(frame: number) {
    if (!Number.isSafeInteger(frame) || frame < 0)
      throw new RangeError("Expected a non-negative integer frame");
    return join(directory, `${frame}.frame`);
  }

  return {
    async load(frame) {
      let entry;
      try {
        const path = file(frame);
        if (!(await lstat(path)).isFile())
          throw new Error("Checkpoint must be a regular file");
        entry = await readFile(path);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT")
          return undefined;
        throw error;
      }
      const payload = entry.subarray(checksumBytes);
      if (
        !isPng(payload) ||
        !entry.subarray(0, checksumBytes).equals(digest(payload))
      )
        return undefined;
      return payload;
    },
    async save(frame, png) {
      if (!isPng(png)) throw new TypeError("Expected a PNG frame");
      const destination = file(frame);
      const temporary = join(directory, `.${randomUUID()}.tmp`);
      try {
        await writeFile(temporary, Buffer.concat([digest(png), png]), {
          flag: "wx",
        });
        await rename(temporary, destination);
      } finally {
        await rm(temporary, { force: true });
      }
    },
  };
}
