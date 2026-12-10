/**
 * `deno task ui:vendor [--check]` (UI-20, UI-21, M22 contract §4.1-§4.3, §5.1; ADR 0138, ADR 0139):
 * vendors the bundled fonts from the pinned `@fontsource-variable/*` packages and builds the icon
 * sprite from `lucide-static` and the engine icons, writing
 *
 * - `packages/ui/assets/fonts/<family>/*.woff2` and `OFL.txt` per family,
 * - `packages/ui/src/fonts/font_faces.g.ts`, `studio_font_faces.g.ts`, `font_metrics.g.ts`,
 * - `packages/ui/assets/icons/toy-icons.svg` and `LICENSE-lucide.txt`,
 * - `packages/ui/src/icons/icon_names.g.ts`.
 *
 * The packages are read from `node_modules/` (`deno install`); nothing imports them at runtime.
 * `--check` builds everything in memory and fails with TAE9728 (fonts) or TAE9729 (icons) when a
 * file differs, is missing or is left over; it writes nothing. An invalid icon fails with TAE9729
 * in both modes.
 *
 * @module
 */

import { toolchainErrors } from "../toolchain/toolchain_errors.ts";
import { formatTypeScript, sameBytes, type VendorFile } from "./vendor_files.ts";
import { FONTS_DIR, planFonts } from "./vendor_fonts.ts";
import { ICONS_DIR, planIcons } from "./vendor_icons.ts";

/** The repository root. */
export const REPOSITORY_ROOT = new URL("../../", import.meta.url);

/** Everything `ui:vendor` would write, and the icon problems that fail it. */
export interface UiVendorPlan {
  readonly files: readonly VendorFile[];
  readonly iconProblems: readonly string[];
}

/** Builds every output in memory. */
export async function planUiAssets(root: URL = REPOSITORY_ROOT): Promise<UiVendorPlan> {
  const format = (_path: string, text: string) => formatTypeScript(root, text);
  const fonts = await planFonts(root, format);
  const icons = await planIcons(root, format);
  return { files: [...fonts, ...icons.files], iconProblems: icons.problems };
}

/** Repository-relative paths of the files under the owned folder `dir` (recursive). */
async function listFiles(root: URL, dir: string): Promise<string[]> {
  const files: string[] = [];
  let entries: Deno.DirEntry[];
  try {
    entries = await Array.fromAsync(Deno.readDir(new URL(`${dir}/`, root)));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return files;
    throw error;
  }
  for (const entry of entries) {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory) files.push(...await listFiles(root, path));
    else files.push(path);
  }
  return files;
}

async function readIfPresent(root: URL, path: string): Promise<Uint8Array | null> {
  try {
    return await Deno.readFile(new URL(path, root));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

/** The differences between the plan and the repository: `<path> (missing|differs|left over)`. */
export async function diffPlan(root: URL, plan: UiVendorPlan): Promise<string[]> {
  const differences: string[] = [];
  const planned = new Set(plan.files.map(({ path }) => path));
  for (const file of plan.files) {
    const current = await readIfPresent(root, file.path);
    if (current === null) differences.push(`${file.path} (missing)`);
    else if (!sameBytes(current, file.bytes)) differences.push(`${file.path} (differs)`);
  }
  for (const dir of [FONTS_DIR, ICONS_DIR]) {
    for (const path of await listFiles(root, dir)) {
      if (!planned.has(path)) differences.push(`${path} (left over)`);
    }
  }
  return differences.sort();
}

/** True for a path the icon half owns (TAE9729); everything else is a font file (TAE9728). */
function isIconPath(path: string): boolean {
  return path.startsWith(`${ICONS_DIR}/`) || path.startsWith("packages/ui/src/icons/");
}

/** Writes the plan and removes left-over files from the owned folders. */
async function writePlan(root: URL, plan: UiVendorPlan): Promise<void> {
  const planned = new Set(plan.files.map(({ path }) => path));
  for (const dir of [FONTS_DIR, ICONS_DIR]) {
    for (const path of await listFiles(root, dir)) {
      if (!planned.has(path)) await Deno.remove(new URL(path, root));
    }
  }
  for (const file of plan.files) {
    const url = new URL(file.path, root);
    await Deno.mkdir(new URL("./", url), { recursive: true });
    const current = await readIfPresent(root, file.path);
    if (current === null || !sameBytes(current, file.bytes)) await Deno.writeFile(url, file.bytes);
  }
}

/** Runs `ui:vendor`; returns the exit code. */
export async function runUiVendor(
  options: { readonly check: boolean; readonly root?: URL },
): Promise<number> {
  const root = options.root ?? REPOSITORY_ROOT;
  const plan = await planUiAssets(root);
  if (plan.iconProblems.length > 0) {
    console.error(toolchainErrors.uiIconsOutOfDate({ problems: plan.iconProblems }).message);
    return 1;
  }
  if (!options.check) {
    await writePlan(root, plan);
    for (const file of plan.files) {
      console.log(`${String(file.bytes.byteLength).padStart(8)}  ${file.path}`);
    }
    console.log(`ui:vendor: wrote ${plan.files.length} files`);
    return 0;
  }
  const differences = await diffPlan(root, plan);
  const fonts = differences.filter((line) => !isIconPath(line));
  const icons = differences.filter(isIconPath);
  if (fonts.length > 0) console.error(toolchainErrors.uiFontsOutOfDate({ files: fonts }).message);
  if (icons.length > 0) {
    console.error(toolchainErrors.uiIconsOutOfDate({ problems: icons }).message);
  }
  if (differences.length > 0) return 1;
  console.log(`ui:vendor: ${plan.files.length} vendored and generated files are up to date`);
  return 0;
}

if (import.meta.main) {
  const unknown = Deno.args.filter((arg) => arg !== "--check");
  if (unknown.length > 0) {
    console.error(`usage: deno task ui:vendor [--check] (unknown: ${unknown.join(" ")})`);
    Deno.exit(2);
  }
  try {
    Deno.exit(await runUiVendor({ check: Deno.args.includes("--check") }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    Deno.exit(1);
  }
}
