import { readFileSync } from "node:fs";
import { posix } from "node:path";
import ts from "typescript";
import type { Resource } from "../../browser/src/renderer.js";
import { isProjectFilePath } from "../../core/src/assets.js";
import { resourceUrl } from "./files.js";
import type { projectReader } from "./files.js";
import { CompilationError, type TypeScriptIssue } from "./diagnostics.js";

import { sdkPrefix, sdkModules, sdkFile } from "./scene-sdk.js";

const virtualRoot = "/__zimotion_project__/";
const jsMime = "text/javascript; charset=utf-8";

// Do not parse or forward formatted messages. They can include literal types
// from other files. A partial set of locations cannot authorize a repair.
function issueLocations(diagnostics: readonly ts.Diagnostic[]) {
  if (diagnostics.length > 12) return;
  const issues: TypeScriptIssue[] = [];
  for (const { file, start, code } of diagnostics) {
    if (!file?.fileName.startsWith(virtualRoot) || start === undefined) return;
    const path = file.fileName.slice(virtualRoot.length);
    if (
      !isProjectFilePath(path) ||
      !/\.m?ts$/u.test(path) ||
      file.isDeclarationFile
    )
      return;
    const { line, character } = file.getLineAndCharacterOfPosition(start);
    issues.push({ path, line: line + 1, column: character + 1, code });
  }
  return issues;
}

function addSdkRuntime(resources: Map<string, Resource>) {
  for (const stem of sdkModules) {
    const url = sdkPrefix + stem + ".js";
    if (!resources.has(url))
      resources.set(url, {
        body: readFileSync(sdkFile(stem, ".js")),
        contentType: jsMime,
      });
  }
}

export function compileModules(
  read: ReturnType<typeof projectReader>,
  entries: readonly string[],
  resources: Map<string, Resource>,
  declaredScripts: ReadonlyMap<string, Buffer>,
): void {
  // Inline HTML modules use native browser resolution, including in HTML-only projects.
  if (
    [...resources.values()].some(
      (resource) => resource.contentType.split(";")[0] === "text/html",
    )
  )
    addSdkRuntime(resources);
  if (!entries.length) return;
  const sourceFiles = new Map<string, ts.SourceFile>();
  const modules = new Map<string, ts.ResolvedModuleFull>();
  const outputUrls = new Map<string, string>();
  const spellings = new Map<string, string>();
  for (const url of resources.keys()) {
    const path = decodeURIComponent(url.slice(1));
    spellings.set(path.toLowerCase(), path);
  }
  const options: ts.CompilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    resolveJsonModule: true,
    strict: true,
    verbatimModuleSyntax: true,
    allowJs: true,
    types: [],
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    skipLibCheck: true,
    noEmitOnError: true,
    outDir: "/__zimotion_output__",
  };

  function register(
    path: string,
    source: string,
    contents: Buffer,
    extension: ts.Extension,
  ) {
    const resolved = { resolvedFileName: virtualRoot + source, extension };
    const file = ts.createSourceFile(
      resolved.resolvedFileName,
      contents.toString("utf8"),
      ts.ScriptTarget.ES2022,
      true,
    );
    // Variable dynamic imports have no finite dependency list for the snapshot.
    function check(node: ts.Node): void {
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        (!node.arguments[0] || !ts.isStringLiteralLike(node.arguments[0]))
      ) {
        const { line, character } = file.getLineAndCharacterOfPosition(
          node.getStart(file),
        );
        throw new Error(
          source +
            ":" +
            (line + 1) +
            ":" +
            (character + 1) +
            ": import() requires a literal module path",
        );
      }
      ts.forEachChild(node, check);
    }
    check(file);
    sourceFiles.set(resolved.resolvedFileName, file);
    modules.set(path, resolved);
    return resolved;
  }

  function registerSdk() {
    addSdkRuntime(resources);
    for (const stem of sdkModules) {
      const path = sdkPrefix.slice(1) + stem;
      const declaration = readFileSync(sdkFile(stem, ".d.ts"));
      register(path + ".js", path + ".d.ts", declaration, ts.Extension.Dts);
    }
  }

  function load(path: string): ts.ResolvedModuleFull {
    if (
      path.startsWith(sdkPrefix.slice(1)) &&
      !modules.has(sdkPrefix.slice(1) + "scene.js")
    )
      registerSdk();
    const existing = modules.get(path);
    if (existing) return existing;
    if (!isProjectFilePath(path) || !/\.(?:m?js|json)$/u.test(path))
      throw new Error(
        "Expected a project-relative JS or declared JSON module: " + path,
      );
    const key = path.toLowerCase();
    if (spellings.has(key) && spellings.get(key) !== path)
      throw new Error("Inconsistent module path casing: " + path);
    spellings.set(key, path);
    const url = resourceUrl(path);
    if (path.endsWith(".json")) {
      const data = resources.get(url);
      if (data?.contentType !== "application/json")
        throw new Error(
          "Declare JSON module " +
            path +
            " with MIME application/json in assets/manifest.json",
        );
      return register(path, path, Buffer.from(data.body), ts.Extension.Json);
    }
    if (resources.has(url) && !declaredScripts.has(path))
      throw new Error("Conflicting resource: " + path);
    const mts = path.endsWith(".mjs");
    const source = path.replace(/\.m?js$/u, mts ? ".mts" : ".ts");
    const declared = declaredScripts.get(path);
    const typed = declared ? undefined : read(source, true);
    if (typed) {
      const resolved = register(
        path,
        source,
        typed,
        mts ? ts.Extension.Mts : ts.Extension.Ts,
      );
      outputUrls.set(resolved.resolvedFileName, url);
      return resolved;
    }
    const js = declared ?? read(path);
    resources.set(url, { body: js, contentType: jsMime });
    return register(path, path, js, mts ? ts.Extension.Mjs : ts.Extension.Js);
  }

  const roots = entries.map((path) => load(path).resolvedFileName);
  const host = ts.createCompilerHost(options);
  const libDir = posix.dirname(
    ts.getDefaultLibFilePath(options).replaceAll("\\", "/"),
  );
  const libPath = (name: string) =>
    posix.dirname(name) === libDir &&
    /^lib(?:\.[\w.-]+)?\.d\.ts$/u.test(posix.basename(name));
  // The project's tsconfig, ambient types, plugins and host node_modules are not inputs.
  host.getCurrentDirectory = () => "/";
  host.fileExists = (name) =>
    sourceFiles.has(name) || (libPath(name) && ts.sys.fileExists(name));
  host.readFile = (name) =>
    sourceFiles.get(name)?.text ??
    (libPath(name) ? ts.sys.readFile(name) : undefined);
  host.getSourceFile = (name, version) => {
    const known = sourceFiles.get(name);
    if (known) return known;
    const text = host.readFile(name);
    return text === undefined
      ? undefined
      : ts.createSourceFile(name, text, version);
  };
  host.directoryExists = (name) =>
    name === libDir || name.startsWith(virtualRoot.slice(0, -1));
  host.getDirectories = () => [];
  host.realpath = (name) => name;
  host.resolveModuleNames = (names, containingFile) =>
    names.map((name) => {
      const parent = containingFile.slice(virtualRoot.length);
      try {
        if (name.startsWith(sdkPrefix)) return load(name.slice(1));
        if (!name.startsWith("./") && !name.startsWith("../"))
          throw new Error("Expected a relative ESM import or a v1 SDK module");
        return load(posix.join(posix.dirname(parent), name));
      } catch (error) {
        throw new Error(
          parent + " imports " + JSON.stringify(name) + ": " + String(error),
          { cause: error },
        );
      }
    });
  const program = ts.createProgram(roots, options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length) {
    throw new CompilationError(
      diagnostics[0]?.file?.fileName.replace(virtualRoot, "") ??
        "zimotion.json",
      ts.formatDiagnostics(diagnostics, {
        getCanonicalFileName: (name) => name,
        getCurrentDirectory: () => virtualRoot,
        getNewLine: () => "\n",
      }),
      issueLocations(diagnostics),
    );
  }
  const emitted = program.emit(
    undefined,
    (_name, text, _bom, _error, sources) => {
      const source = sources?.[0];
      const url = source && outputUrls.get(source.fileName);
      if (url) resources.set(url, { body: text, contentType: jsMime });
    },
  );
  if (emitted.emitSkipped)
    throw new Error("TypeScript did not emit the scene modules");
}
