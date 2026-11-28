/**
 * `deno task check:bundle`: verify that the plain production builds in `apps/sandbox/dist` and
 * `apps/demo/dist` (from `deno task build`, without `VITE_TOYART_AUTOMATION`) are gated like a
 * production build (owner decision 1, §8.5 of docs/architecture/m01-runtime-api.md):
 *
 * 1. Vite replaced every `import.meta.env` (otherwise `build_flags.ts` would treat the bundle as a
 *    dev build and install `window.__toyart`);
 * 2. the replaced env object says `DEV:!1` and never `DEV:!0`;
 * 3. it does not set `VITE_TOYART_AUTOMATION` to "true";
 * 4. Rapier (its inlined WASM) sits in exactly one chunk of its own that the page does not load
 *    eagerly: not an entry chunk of `index.html`, not a `<link rel="modulepreload">` of it, and not
 *    reachable from an entry chunk through static imports. So the physics engine arrives through
 *    the dynamic import in `load_rapier.ts` (M02 contract §0, ADR 0028, invariant P10).
 *
 * Run it right after `deno task build`; `deno task e2e` rebuilds both `dist` folders with
 * automation on, so running this after the e2e build fails on purpose.
 *
 * @module
 */

/** The app builds this check covers, relative to the repository root. */
const APPS = ["apps/sandbox", "apps/demo"] as const;

/** Start of every inlined WebAssembly module in base64 (the "\0asm" magic plus version 1). */
const INLINED_WASM = "AGFzbQEAAAA";

/** Static imports of sibling chunks (`import{a as b}from"./x.js"`, `import"./x.js"`), never `import(`. */
const STATIC_IMPORT =
  /\bimport\s*(?:[{*][^;]*?from\s*|[\w$]+\s+from\s*)?["']\.\/([\w.-]+\.js)["']/g;

/**
 * Chunk file names `index.html` loads eagerly: its `<script src>` entries, its modulepreload links,
 * and every chunk those reach through static imports (`staticImportsOf` reads a chunk's imports).
 */
export function eagerChunks(
  html: string,
  staticImportsOf: (chunk: string) => readonly string[],
): Set<string> {
  const roots = [
    ...html.matchAll(/<script[^>]*\ssrc="[^"]*\/assets\/([^"]+\.js)"/g),
    ...html.matchAll(/<link[^>]*rel="modulepreload"[^>]*href="[^"]*\/assets\/([^"]+\.js)"/g),
    ...html.matchAll(/<link[^>]*href="[^"]*\/assets\/([^"]+\.js)"[^>]*rel="modulepreload"/g),
  ].map((m) => m[1]);
  const eager = new Set<string>();
  const queue = [...roots];
  while (queue.length > 0) {
    const chunk = queue.pop()!;
    if (eager.has(chunk)) continue;
    eager.add(chunk);
    queue.push(...staticImportsOf(chunk));
  }
  return eager;
}

/** The sibling chunks a chunk imports statically (dynamic `import()` excluded). */
export function staticImports(code: string): string[] {
  return [...code.matchAll(STATIC_IMPORT)].map((m) => m[1]);
}

/** Problems with where Rapier ended up: one chunk of its own, never loaded eagerly. */
export function rapierProblems(
  rapierChunks: readonly string[],
  eager: ReadonlySet<string>,
): string[] {
  if (rapierChunks.length === 0) return ["no chunk contains Rapier's inlined WASM"];
  const problems: string[] = [];
  if (rapierChunks.length > 1) problems.push(`Rapier is bundled twice: ${rapierChunks.join(", ")}`);
  for (const chunk of rapierChunks) {
    if (eager.has(chunk)) {
      problems.push(
        `${chunk}: Rapier is loaded eagerly (entry, modulepreload or a static import of one) instead of through its dynamic import`,
      );
    }
  }
  return problems;
}

/** Problems found in one bundle file. */
export function problemsIn(name: string, code: string): string[] {
  const problems: string[] = [];
  if (code.includes("import.meta.env")) {
    problems.push(`${name}: import.meta.env was not replaced, so the bundle counts as a dev build`);
  }
  if (/[{,]DEV:!0[,}]/.test(code)) problems.push(`${name}: env object says DEV:!0 (a dev build)`);
  if (/VITE_TOYART_AUTOMATION:\s*["'`]true["'`]/.test(code)) {
    problems.push(`${name}: VITE_TOYART_AUTOMATION is "true" (an automation build)`);
  }
  return problems;
}

/** Check one app's `dist`; returns its problems and the Rapier chunk names. */
async function checkApp(app: string): Promise<{ problems: string[]; rapier: string[] }> {
  const distDir = new URL(`../../${app}/dist/`, import.meta.url);
  const assetsDir = new URL("assets/", distDir);
  const problems: string[] = [];
  const codeOf = new Map<string, string>();
  let sawProductionEnv = false;
  const rapier: string[] = [];
  try {
    for await (const entry of Deno.readDir(assetsDir)) {
      if (!entry.isFile || !entry.name.endsWith(".js")) continue;
      const code = await Deno.readTextFile(new URL(entry.name, assetsDir));
      codeOf.set(entry.name, code);
      problems.push(...problemsIn(`${app}: ${entry.name}`, code));
      if (/[{,]DEV:!1[,}]/.test(code)) sawProductionEnv = true;
      if (code.includes(INLINED_WASM)) rapier.push(entry.name);
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  if (codeOf.size === 0) {
    problems.push(`no bundle in ${app}/dist/assets (run \`deno task build\`)`);
    return { problems, rapier };
  }
  if (!sawProductionEnv) problems.push(`${app}: no replaced env object with DEV:!1 found`);
  const html = await Deno.readTextFile(new URL("index.html", distDir));
  const eager = eagerChunks(html, (chunk) => staticImports(codeOf.get(chunk) ?? ""));
  problems.push(...rapierProblems(rapier, eager).map((problem) => `${app}: ${problem}`));
  return { problems, rapier };
}

async function main(): Promise<number> {
  const problems: string[] = [];
  const found: string[] = [];
  for (const app of APPS) {
    const result = await checkApp(app);
    problems.push(...result.problems);
    found.push(`${app}: ${result.rapier.join(", ")}`);
  }
  if (problems.length > 0) {
    console.error(`Production bundle check failed:\n- ${problems.join("\n- ")}`);
    return 1;
  }
  console.log(
    `Production bundle check passed: no dev tools, no automation, Rapier in its own lazily loaded ` +
      `chunk (${found.join("; ")}).`,
  );
  return 0;
}

if (import.meta.main) Deno.exit(await main());
