/**
 * Bundle groups of a production build (PERF-03, PERF-11; M18 §4.1, §15.3): the gzip bytes of the
 * `eager` group (the chunks `index.html` loads at start, the same group `check:bundle` measures),
 * of `core` (every JS chunk except the chunks of three.js, Rapier and the editor) and of `total`
 * (every JS chunk), and the regression rule `perf:check` applies to them.
 *
 * Which chunk belongs to three.js is read off the chunk file name: Vite names a chunk after its
 * first module, three's modules are `three.*` and PascalCase addons (`GLTFLoader`, `BloomNode`,
 * `SkeletonUtils`) plus the decoder libraries three ships (`draco_*`, `meshopt_decoder.module`),
 * while every engine and app module is snake_case (AGENTS.md naming). Rapier is recognised by its
 * inlined WASM and bindings, the editor by its marker (`check_production_bundle.ts` rules).
 *
 * @module
 */

import {
  eagerChunks,
  EDITOR_MARKER,
  EDITOR_MODULES,
  gzipSize,
  isRapierChunk,
  staticImports,
} from "../../apps/sandbox/check_production_bundle.ts";
import type { BundleSizes } from "./budgets.ts";

/** The app builds `perf:check` measures (folder under `apps/`; the budget key is the folder name). */
export const BUDGET_APPS = ["sandbox", "demo"] as const;

/** The bundle groups in report order. */
export const BUNDLE_GROUPS = ["eager", "core", "total"] as const;

/** One bundle group. */
export type BundleGroup = typeof BUNDLE_GROUPS[number];

/** Chunk file names of three.js modules: `three.*`, PascalCase addons and three's decoder libs. */
const THREE_CHUNK = /^(three\.[\w.]+|[A-Z][A-Za-z0-9]*|draco_[a-z_]+|meshopt_decoder\.module)-/;

/** Why a chunk is left out of `core`, or null when it counts (pure, by file name and code). */
export function excludedFromCore(name: string, code: string): "three" | "rapier" | "editor" | null {
  if (isRapierChunk(code)) return "rapier";
  if (code.includes(EDITOR_MARKER) || EDITOR_MODULES.some((module) => name.includes(module))) {
    return "editor";
  }
  if (THREE_CHUNK.test(name)) return "three";
  return null;
}

/** The JS chunks of a build: file name to code. */
export type ChunkCode = ReadonlyMap<string, string>;

/** Gzip sizes of the three groups of one build (`html` = its `index.html`). */
export async function measureBundles(html: string, chunks: ChunkCode): Promise<BundleSizes> {
  const eager = eagerChunks(html, (chunk) => staticImports(chunks.get(chunk) ?? ""));
  const eagerGzip = await gzipSize([...eager].sort().map((chunk) => chunks.get(chunk) ?? ""));
  let core = 0;
  let total = 0;
  for (const [name, code] of [...chunks].sort(([a], [b]) => a.localeCompare(b))) {
    const size = await gzipSize([code]);
    total += size;
    if (excludedFromCore(name, code) === null) core += size;
  }
  return { eager: eagerGzip, core, total };
}

/** Reads `dist/index.html` and every `dist/assets/*.js` of an app; throws when there is no build. */
export async function readBuild(distDir: URL): Promise<{ html: string; chunks: ChunkCode }> {
  const chunks = new Map<string, string>();
  const assetsDir = new URL("assets/", distDir);
  try {
    for await (const entry of Deno.readDir(assetsDir)) {
      if (entry.isFile && entry.name.endsWith(".js")) {
        chunks.set(entry.name, await Deno.readTextFile(new URL(entry.name, assetsDir)));
      }
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  if (chunks.size === 0) {
    throw new Error(`no build in ${distDir.pathname} (run \`deno task build\` first)`);
  }
  return { html: await Deno.readTextFile(new URL("index.html", distDir)), chunks };
}

/** Measures `apps/<app>/dist` of every budget app (default the repository's). */
export async function measureApps(
  appsDir: URL = new URL("../../apps/", import.meta.url),
  apps: readonly string[] = BUDGET_APPS,
): Promise<Record<string, BundleSizes>> {
  const sizes: Record<string, BundleSizes> = {};
  for (const app of apps) {
    const { html, chunks } = await readBuild(new URL(`${app}/dist/`, appsDir));
    sizes[app] = await measureBundles(html, chunks);
  }
  return sizes;
}

/** What {@link compareBundles} found. */
export interface BundleComparison {
  /** Over the baseline by more than the tolerance, or `core` over the PERF-03 limit (TAE9718). */
  readonly problems: string[];
  /** `<app>` without a baseline (TAE9719, passes). */
  readonly missing: string[];
  /** One line per app and group for the report. */
  readonly lines: string[];
}

function kb(bytes: number): string {
  return `${(bytes / 1000).toFixed(1)} kB`;
}

/**
 * The regression rule of §15.3: a group more than `regression` above its baseline fails, `core`
 * above `coreLimit` fails regardless of the baseline, an app without a baseline is reported.
 */
export function compareBundles(
  measured: Readonly<Record<string, BundleSizes>>,
  baselines: Readonly<Record<string, BundleSizes>>,
  regression: number,
  coreLimit: number,
): BundleComparison {
  const problems: string[] = [];
  const missing: string[] = [];
  const lines: string[] = [];
  for (const [app, sizes] of Object.entries(measured)) {
    const baseline = baselines[app];
    if (baseline === undefined) missing.push(app);
    if (sizes.core > coreLimit) {
      problems.push(`${app} core: ${kb(sizes.core)} is over the PERF-03 limit of ${kb(coreLimit)}`);
    }
    for (const group of BUNDLE_GROUPS) {
      const size = sizes[group];
      if (baseline === undefined) {
        lines.push(`${app} ${group}: ${kb(size)} (no baseline)`);
        continue;
      }
      const base = baseline[group];
      const change = base === 0 ? 0 : (size - base) / base;
      const percent = `${change >= 0 ? "+" : ""}${(change * 100).toFixed(1)} %`;
      lines.push(`${app} ${group}: ${kb(size)} (baseline ${kb(base)}, ${percent})`);
      if (size > base * (1 + regression)) {
        problems.push(
          `${app} ${group}: ${kb(size)} is ${percent} over its baseline ${kb(base)} ` +
            `(tolerance ${(regression * 100).toFixed(0)} %)`,
        );
      }
    }
  }
  return { problems, missing, lines };
}
