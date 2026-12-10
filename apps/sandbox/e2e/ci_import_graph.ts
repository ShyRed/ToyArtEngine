/**
 * The static import graph of the e2e files (QA-26, M24 §8, ADR 0134): for every module inside an
 * app's `e2e/` folder, the `*.e2e.ts` files that reach it by static or dynamic imports, read from
 * one `deno info --json` call over a temporary root module that imports every e2e file. The
 * `E2E plan` job of `.github/workflows/ci.yml` builds it and hands it to `selectShards`
 * (`ci_paths.ts`), which stays a pure function.
 *
 * Only modules under `apps/<app>/e2e/` are keys: a package module that an e2e helper imports for a
 * type or a constant also reaches the e2e run through the app build, so a change there must not
 * narrow the shards to the importers (the Shard Path Table decides it, or every shard runs). Not a
 * test file.
 *
 * @module
 */

/** Module (repository-relative path) → the e2e files (repository-relative) that import it. */
export type E2eImportGraph = Map<string, Set<string>>;

/** One dependency of a module in `deno info --json`. */
interface DenoInfoDependency {
  readonly code?: { readonly specifier: string };
  readonly type?: { readonly specifier: string };
}

/** The part of `deno info --json` this module reads. */
export interface DenoInfoJson {
  readonly roots: readonly string[];
  readonly modules: readonly {
    readonly specifier: string;
    readonly dependencies?: readonly DenoInfoDependency[];
  }[];
}

/** The repository root as a `file:` URL ending in `/`. */
export const REPO_ROOT_URL = new URL("../../../", import.meta.url);

/** Whether a repository-relative path is a module inside an app's `e2e/` folder. */
export function isE2eFolderModule(path: string): boolean {
  return /^apps\/[^/]+\/e2e\/[^/]+\.(ts|tsx|js|json)$/.test(path);
}

/** The repository-relative path of a `file:` specifier under `repoRoot`, or null. */
function repoPath(specifier: string, repoRoot: URL): string | null {
  const prefix = repoRoot.href.toLowerCase();
  if (!specifier.toLowerCase().startsWith(prefix)) return null;
  return decodeURIComponent(specifier.slice(prefix.length));
}

/**
 * The graph of `info`: every e2e-folder module (repository-relative) with the e2e files in
 * `e2eFiles` that reach it through the module graph (an e2e file reaches itself).
 */
export function importGraphFromInfo(
  info: DenoInfoJson,
  e2eFiles: readonly string[],
  repoRoot: URL = REPO_ROOT_URL,
): E2eImportGraph {
  const edges = new Map<string, string[]>();
  for (const module of info.modules) {
    const targets: string[] = [];
    for (const dependency of module.dependencies ?? []) {
      if (dependency.code !== undefined) targets.push(dependency.code.specifier);
      if (dependency.type !== undefined) targets.push(dependency.type.specifier);
    }
    edges.set(module.specifier.toLowerCase(), targets);
  }
  const reached = new Map<string, string[]>();
  for (const e2eFile of e2eFiles) {
    const start = new URL(e2eFile, repoRoot).href;
    const seen = new Set<string>([start.toLowerCase()]);
    const stack = [start];
    const modules: string[] = [];
    while (stack.length > 0) {
      const specifier = stack.pop()!;
      const path = repoPath(specifier, repoRoot);
      if (path !== null && isE2eFolderModule(path)) modules.push(path);
      for (const next of edges.get(specifier.toLowerCase()) ?? []) {
        if (seen.has(next.toLowerCase())) continue;
        seen.add(next.toLowerCase());
        stack.push(next);
      }
    }
    reached.set(e2eFile, modules);
  }
  return importGraphOf(reached);
}

/** The graph of e2e file → the e2e-folder modules it reaches (the file itself included). */
export function importGraphOf(reached: ReadonlyMap<string, readonly string[]>): E2eImportGraph {
  const graph: E2eImportGraph = new Map();
  for (const [e2eFile, modules] of reached) {
    for (const module of [e2eFile, ...modules]) {
      let importers = graph.get(module);
      if (importers === undefined) {
        importers = new Set();
        graph.set(module, importers);
      }
      importers.add(e2eFile);
    }
  }
  return graph;
}

/** The `file:` URL of an absolute path (`C:\\x\\y` or `/x/y`). */
function fileUrl(path: string): string {
  const slashed = path.replaceAll("\\", "/");
  return new URL(`file://${slashed.startsWith("/") ? "" : "/"}${slashed}`).href;
}

/**
 * The import graph of `e2eFiles` (repository-relative `*.e2e.ts` paths): one `deno info --json`
 * over a temporary module that imports them all, run in the repository root (its `deno.json`).
 */
export async function buildE2eImportGraph(e2eFiles: readonly string[]): Promise<E2eImportGraph> {
  const root = await Deno.makeTempFile({ prefix: "toyart-e2e-graph-", suffix: ".ts" });
  try {
    const imports = e2eFiles.map((file) => `import "${new URL(file, REPO_ROOT_URL).href}";\n`);
    await Deno.writeTextFile(root, imports.join(""));
    const output = await new Deno.Command(Deno.execPath(), {
      // A file URL: a bare Windows temp path outside the repository is not read as a module.
      args: ["info", "--json", fileUrl(root)],
      cwd: REPO_ROOT_URL,
      stdout: "piped",
      stderr: "piped",
    }).output();
    if (!output.success) {
      throw new Error(`deno info: ${new TextDecoder().decode(output.stderr).trim()}`);
    }
    return importGraphFromInfo(JSON.parse(new TextDecoder().decode(output.stdout)), e2eFiles);
  } finally {
    await Deno.remove(root);
  }
}
