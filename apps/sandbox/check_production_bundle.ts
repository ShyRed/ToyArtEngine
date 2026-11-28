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
 *    the dynamic import in `load_rapier.ts` (M02 contract §0, ADR 0028, invariant P10). A Rapier
 *    chunk holds both the inlined-WASM marker and `rawintegrationparameters` (KTX2Loader's chunk
 *    inlines the zstd decoder WASM, so the marker alone is not enough; M04 §17.5);
 * 5. M04 §17.5, D15: three's glTF addons (GLTFLoader, KTX2Loader, DRACOLoader, MeshoptDecoder,
 *    SkeletonUtils) are not in eager chunks; no chunk carries the dev content channel
 *    (`toyart:content-changed`), a `window.toyart =` install, `@gltf-transform` or `ktx2-encoder`;
 * 6. `dist/content/assets.manifest.json` exists, every file it lists exists in `dist/content/` with
 *    its SHA-256, and there is no `dist/content/source/`.
 *
 * It also reports the gzip size of the eager chunks and their growth over the M03 builds; growth
 * above the M04 budget (45 kB, §17.5) is reported as a warning (a budget for the PR, not a gate).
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

/**
 * A string only Rapier's bindings contain (with INLINED_WASM it identifies the Rapier chunk): the
 * wasm-bindgen export names (`rawintegrationparameters_new`, ...) survive minification, the class
 * name `RawIntegrationParameters` does not (M04 §17.5 implementation note).
 */
const RAPIER_MARKER = "rawintegrationparameters";

/** One string per three.js addon that survives minification (verified in the Vite 8.3.8 build). */
export const ADDON_MARKERS: Readonly<Record<string, string>> = {
  GLTFLoader: "THREE.GLTFLoader",
  KTX2Loader: "THREE.KTX2Loader",
  DRACOLoader: "THREE.DRACOLoader",
  MeshoptDecoder: "meshopt_decodeVertexBuffer",
  SkeletonUtils: "preserveBonePositions",
};

/** Strings no production chunk may contain (D15): the dev channel, the console install, the importer. */
export const FORBIDDEN_STRINGS: readonly string[] = [
  "toyart:content-changed",
  "window.toyart =",
  "window.toyart=",
  "@gltf-transform",
  "ktx2-encoder",
];

/** True for a chunk that holds Rapier: its inlined WASM and its bindings. */
export function isRapierChunk(code: string): boolean {
  return code.includes(INLINED_WASM) && code.includes(RAPIER_MARKER);
}

/** Addons whose marker appears in an eager chunk (they must load through dynamic imports only). */
export function addonProblems(
  codeOf: ReadonlyMap<string, string>,
  eager: ReadonlySet<string>,
): string[] {
  const problems: string[] = [];
  for (const chunk of eager) {
    const code = codeOf.get(chunk) ?? "";
    for (const [addon, marker] of Object.entries(ADDON_MARKERS)) {
      if (code.includes(marker)) problems.push(`${chunk}: ${addon} is in an eager chunk`);
    }
  }
  return problems;
}

/** Forbidden strings found in one chunk. */
export function forbiddenStringProblems(name: string, code: string): string[] {
  return FORBIDDEN_STRINGS.filter((text) => code.includes(text))
    .map((text) => `${name}: contains "${text}" (dev content machinery in production, D15)`);
}

/** SHA-256 of bytes as the Asset Manifest writes it. */
async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>);
  const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0"));
  return `sha256-${hex.join("")}`;
}

/**
 * Problems with the shipped content (D15): each file the manifest lists, read through `readFile`
 * (undefined when missing), must match its hash; a `source/` folder must not exist.
 */
export async function contentProblems(
  manifestText: string | undefined,
  readFile: (file: string) => Promise<Uint8Array | undefined>,
  hasSourceFolder: boolean,
): Promise<string[]> {
  if (manifestText === undefined) return ["dist/content/assets.manifest.json is missing"];
  const problems: string[] = [];
  if (hasSourceFolder) problems.push("dist/content/source/ was emitted (sources never ship)");
  const manifest = JSON.parse(manifestText) as {
    assets?: Record<string, { file: string; hash: string }>;
  };
  for (const [id, entry] of Object.entries(manifest.assets ?? {})) {
    const bytes = entry.file.includes("..") ? undefined : await readFile(entry.file);
    if (bytes === undefined) {
      problems.push(`${id}: dist/content/${entry.file} is missing`);
    } else if (await sha256(bytes) !== entry.hash) {
      problems.push(`${id}: dist/content/${entry.file} does not match its manifest hash`);
    }
  }
  return problems;
}

/**
 * Eager-chunk gzip bytes of the M03 builds (commit 4b9fada, measured with {@link gzipSize}): the base
 * of the M04 entry-chunk growth budget.
 */
export const M03_EAGER_GZIP_BYTES: Readonly<Record<string, number>> = {
  "apps/sandbox": 198_822,
  "apps/demo": 190_159,
};

/** M04 §17.5: entry chunk growth (gzip) from assets + world + animator code, per app (the target; a warning). */
export const ENTRY_GROWTH_BUDGET_BYTES = 45_000;

/**
 * The measured cap above the M03 builds that fails the check (M04 §17.5 implementation note: the
 * shipped growth is about 70 kB, over the 45 kB target, so the growth is at least capped).
 */
export const ENTRY_GROWTH_CAP_BYTES = 75_000;

/** A problem when the eager chunks of `app` grew more than the cap since M03; null otherwise. */
export function growthProblem(app: string, eagerGzip: number): string | null {
  const base = M03_EAGER_GZIP_BYTES[app];
  if (base === undefined || eagerGzip - base <= ENTRY_GROWTH_CAP_BYTES) return null;
  return `${app}: eager chunks grew ${((eagerGzip - base) / 1000).toFixed(1)} kB since M03, ` +
    `over the ${
      ENTRY_GROWTH_CAP_BYTES / 1000
    } kB cap (lazy-load code a Game without documents never runs)`;
}

/** The growth line of one app, with a warning when it exceeds the budget. */
export function growthReport(app: string, eagerGzip: number): string {
  const base = M03_EAGER_GZIP_BYTES[app];
  const size = `${app}: ${(eagerGzip / 1000).toFixed(1)} kB`;
  if (base === undefined) return size;
  const growth = eagerGzip - base;
  const over = growth > ENTRY_GROWTH_BUDGET_BYTES
    ? ` (over the ${ENTRY_GROWTH_BUDGET_BYTES / 1000} kB M04 budget)`
    : "";
  return `${size}, ${growth >= 0 ? "+" : ""}${(growth / 1000).toFixed(1)} kB since M03${over}`;
}

/** Gzip size in bytes of the concatenated chunks. */
export async function gzipSize(codes: readonly string[]): Promise<number> {
  const stream = new Blob([...codes]).stream().pipeThrough(new CompressionStream("gzip"));
  return (await new Response(stream).arrayBuffer()).byteLength;
}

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

/** The bytes of a file, or undefined when it does not exist. */
async function readIfExists(url: URL): Promise<Uint8Array | undefined> {
  try {
    return await Deno.readFile(url);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return undefined;
    throw error;
  }
}

/** Check one app's `dist/content` (M04 §17.5). */
async function checkContent(app: string, distDir: URL): Promise<string[]> {
  const contentDir = new URL("content/", distDir);
  const manifest = await readIfExists(new URL("assets.manifest.json", contentDir));
  const hasSource = await Deno.stat(new URL("source/", contentDir)).then(() => true, () => false);
  const problems = await contentProblems(
    manifest === undefined ? undefined : new TextDecoder().decode(manifest),
    (file) => readIfExists(new URL(file, contentDir)),
    hasSource,
  );
  return problems.map((problem) => `${app}: ${problem}`);
}

/** Check one app's `dist`; returns its problems, the Rapier chunk names and the eager gzip size. */
async function checkApp(
  app: string,
): Promise<{ problems: string[]; rapier: string[]; eagerGzip: number }> {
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
      problems.push(...forbiddenStringProblems(`${app}: ${entry.name}`, code));
      if (/[{,]DEV:!1[,}]/.test(code)) sawProductionEnv = true;
      if (isRapierChunk(code)) rapier.push(entry.name);
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  if (codeOf.size === 0) {
    problems.push(`no bundle in ${app}/dist/assets (run \`deno task build\`)`);
    return { problems, rapier, eagerGzip: 0 };
  }
  if (!sawProductionEnv) problems.push(`${app}: no replaced env object with DEV:!1 found`);
  const html = await Deno.readTextFile(new URL("index.html", distDir));
  const eager = eagerChunks(html, (chunk) => staticImports(codeOf.get(chunk) ?? ""));
  problems.push(...rapierProblems(rapier, eager).map((problem) => `${app}: ${problem}`));
  problems.push(...addonProblems(codeOf, eager).map((problem) => `${app}: ${problem}`));
  problems.push(...await checkContent(app, distDir));
  const eagerGzip = await gzipSize([...eager].sort().map((chunk) => codeOf.get(chunk) ?? ""));
  return { problems, rapier, eagerGzip };
}

async function main(): Promise<number> {
  const problems: string[] = [];
  const found: string[] = [];
  const sizes: string[] = [];
  for (const app of APPS) {
    const result = await checkApp(app);
    problems.push(...result.problems);
    found.push(`${app}: ${result.rapier.join(", ")}`);
    sizes.push(growthReport(app, result.eagerGzip));
    const growth = growthProblem(app, result.eagerGzip);
    if (growth !== null) problems.push(growth);
  }
  const overBudget = sizes.filter((line) => line.includes("over the"));
  if (overBudget.length > 0) {
    console.warn(`Entry chunk budget warning:\n- ${overBudget.join("\n- ")}`);
  }
  if (problems.length > 0) {
    console.error(`Production bundle check failed:\n- ${problems.join("\n- ")}`);
    return 1;
  }
  console.log(
    `Production bundle check passed: no dev tools, no automation, Rapier in its own lazily loaded ` +
      `chunk (${found.join("; ")}); glTF addons lazy; content files match their manifest. ` +
      `Eager chunks (gzip): ${sizes.join("; ")}.`,
  );
  return 0;
}

if (import.meta.main) Deno.exit(await main());
