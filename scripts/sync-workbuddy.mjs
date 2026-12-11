import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const mode = args[0];
if (args.length > 1 || (mode && !["--check", "--install-hook"].includes(mode)))
  throw new Error(
    "Usage: node scripts/sync-workbuddy.mjs [--install-hook|--check]",
  );
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", windowsHide: true }).trimEnd();
const root = git("rev-parse", "--show-toplevel");
process.chdir(root);
const marker = "<!-- Managed by ZiMotion WorkBuddy sync -->";

if (mode === "--install-hook") {
  const path = git(
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "hooks/post-commit",
  );
  // Do not replace user hooks or install into a shared hooks directory.
  const sharedGit = git(
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  );
  if (resolve(dirname(path)) !== resolve(sharedGit, "hooks"))
    throw new Error(
      "Custom hooksPath: add node scripts/sync-workbuddy.mjs to your existing post-commit hook.",
    );
  const content =
    '#!/bin/sh\nset -e\ncd "$(git rev-parse --show-toplevel)"\ngit show HEAD:scripts/sync-workbuddy.mjs | node --input-type=module\n';
  mkdirSync(dirname(path), { recursive: true });
  if (existsSync(path)) {
    if (readFileSync(path, "utf8") !== content)
      throw new Error(
        "Existing post-commit hook: preserve it and add node scripts/sync-workbuddy.mjs.",
      );
  } else writeFileSync(path, content, { flag: "wx", mode: 0o755 });
  console.log("Installed ZiMotion post-commit hook: " + path);
} else {
  const skill = join(
    process.env.ZIMOTION_WORKBUDDY_SKILLS ||
      join(homedir(), ".workbuddy", "skills"),
    "zimotion",
  );
  const versions = join(skill, ".versions");
  const entry = join(skill, "SKILL.md");
  const revision = git("rev-parse", "--verify", "HEAD^{commit}");
  const runtime = join(versions, revision);
  const template = git("show", revision + ":integrations/workbuddy/SKILL.md");
  const psString = (value) => "'" + value.replaceAll("'", "''") + "'";
  const ffmpeg = join(root, ".tmp", "ffmpeg", "ffmpeg.exe");
  const localTools =
    process.platform === "win32" && existsSync(ffmpeg)
      ? "if (!$env:ZIMOTION_FFMPEG -and !(Get-Command ffmpeg -ErrorAction SilentlyContinue)) { $env:ZIMOTION_FFMPEG = " +
        psString(ffmpeg) +
        " }"
      : "";
  const content =
    template
      .replaceAll("{{revision}}", revision)
      .replaceAll("{{local_tools_ps}}", () => localTools)
      .replaceAll("{{runtime_ps}}", () => psString(runtime)) + "\n";
  function verifyTree(directory) {
    for (const record of git("ls-tree", "-rz", revision)
      .split("\0")
      .filter(Boolean)) {
      const tab = record.indexOf("\t");
      const path = record.slice(tab + 1);
      const [mode, type, id] = record.slice(0, tab).split(" ");
      if (type !== "blob" || !["100644", "100755"].includes(mode))
        throw new Error("Unsupported snapshot entry: " + path);
      const bytes = readFileSync(join(directory, path));
      const hash = createHash(id.length === 40 ? "sha1" : "sha256")
        .update("blob " + bytes.length + "\0")
        .update(bytes)
        .digest("hex");
      if (hash !== id)
        throw new Error("WorkBuddy snapshot differs from HEAD: " + path);
    }
  }
  if (mode !== "--check") {
    for (const path of [skill, versions, runtime, entry]) {
      if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
        throw new Error("Refusing to replace a linked path: " + path);
    }
    if (existsSync(entry) && !readFileSync(entry, "utf8").includes(marker))
      throw new Error("An unmanaged zimotion skill already exists at " + entry);
    mkdirSync(versions, { recursive: true });
    if (!existsSync(runtime)) {
      const staging = mkdtempSync(join(versions, ".sync-"));
      try {
        const tar = join(staging, "source.tar");
        const tree = join(staging, "tree");
        mkdirSync(tree);
        git("archive", "--format=tar", "--output=" + tar, revision);
        execFileSync("tar", ["-xf", "source.tar", "-C", "tree"], {
          cwd: staging,
          windowsHide: true,
        });
        verifyTree(tree);
        try {
          renameSync(tree, runtime);
        } catch (error) {
          if (!existsSync(runtime)) throw error;
        }
      } finally {
        rmSync(staging, { recursive: true, force: true });
      }
    }
    const temp = join(skill, ".skill-" + randomUUID());
    try {
      writeFileSync(temp, content, { flag: "wx" });
      if (git("rev-parse", "HEAD") !== revision)
        throw new Error("HEAD changed during WorkBuddy sync; rerun sync");
      renameSync(temp, entry);
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
    }
  }
  verifyTree(runtime);
  if (readFileSync(entry, "utf8") !== content)
    throw new Error("WorkBuddy Skill version does not match HEAD");
  console.log("WorkBuddy " + revision + "\n" + runtime);
}
