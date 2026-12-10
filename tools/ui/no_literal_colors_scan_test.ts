/**
 * The literal colour lint (UI-19, M22 contract §3.4, invariant 1): component CSS of `@toyart/ui`,
 * the engine's Screens, kit, dev tools, local co-op and touch glue, `@toyart/editor` and the apps'
 * and templates' `ui/` folders holds no literal colour; only the token-definition files may.
 * Every literal is reported with its file, line and text.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { findLiteralColors } from "./literal_colors.ts";

const ROOT = new URL("../../", import.meta.url);

/** The folders the lint reads (missing ones are skipped). */
const SCANNED = [
  "packages/ui/src/",
  "packages/engine/src/screens/",
  "packages/engine/src/kit/",
  "packages/engine/src/dev/",
  "packages/engine/src/local_coop/",
  "packages/engine/src/touch/",
  "packages/editor/src/",
  "apps/demo/src/ui/",
  "apps/examples/src/ui/",
];

/** Token-definition files: the only ones allowed to hold literal colours (§3.4). */
const TOKEN_DEFINITION_FILES = [
  "packages/ui/src/theme/tokens_css.ts",
  "packages/ui/src/theme/studio_theme.ts",
  "packages/ui/src/theme/theme_colors.ts",
  "packages/ui/src/theme/high_contrast.ts",
  "packages/ui/src/local/local_player_colors.ts",
  "packages/ui/src/glyphs/glyph_templates.ts",
];

/**
 * Paths that still hold literal colours while M22's streams clean their own areas in parallel;
 * each entry names the stream that removes it. M22 is done when this list is empty. At the start
 * of M22 only these two files held literals; the Screens, kit, local co-op, touch, widget, demo
 * and template folders (streams D1, D2 and wave 2) were already clean and must stay so.
 */
export const NOT_YET_CLEAN: readonly string[] = [
  // B (editor): editor_css.ts moves from --editor-* to the Studio Theme tokens (§6.2).
  "packages/editor/src/css/editor_css.ts",
  // C (engine dev): the debug overlay panel is themed with the Studio Theme (§12.4).
  "packages/engine/src/dev/debug_overlay_panel.ts",
];

/** Folders that must be clean on every branch of M22 (stream A's). */
const ALWAYS_CLEAN = [
  "packages/ui/src/theme/",
  "packages/ui/src/fonts/",
  "packages/ui/src/icons/",
  "packages/ui/src/overlay/",
];

/** Template clients' `client/src/ui/` folders. */
async function templateUiFolders(): Promise<string[]> {
  const folders: string[] = [];
  try {
    for await (const entry of Deno.readDir(new URL("templates/content/", ROOT))) {
      if (entry.isDirectory) folders.push(`templates/content/${entry.name}/client/src/ui/`);
    }
  } catch (error) {
    if (!(error instanceof Deno.errors.NotFound)) throw error;
  }
  return folders;
}

/** True for a source the lint reads: `.ts`/`.tsx`, no tests or benches. */
function isScannedSource(name: string): boolean {
  return /\.tsx?$/.test(name) && !/(_test|_bench|\.bench|\.test)\.tsx?$/.test(name);
}

/** Every scanned file under `folder` (repository-relative, `/`-separated). */
async function sourcesUnder(folder: string): Promise<string[]> {
  const files: string[] = [];
  let entries: Deno.DirEntry[];
  try {
    entries = await Array.fromAsync(Deno.readDir(new URL(folder, ROOT)));
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return files;
    throw error;
  }
  for (const entry of entries) {
    const path = `${folder}${entry.name}`;
    if (entry.isDirectory) files.push(...await sourcesUnder(`${path}/`));
    else if (entry.isFile && isScannedSource(entry.name)) files.push(path);
  }
  return files;
}

/** `file:line: literal` for every literal colour under `folders`, skipping `skip` prefixes. */
async function violations(
  folders: readonly string[],
  skip: readonly string[],
): Promise<string[]> {
  const lines: string[] = [];
  for (const folder of folders) {
    for (const path of await sourcesUnder(folder)) {
      if (TOKEN_DEFINITION_FILES.includes(path)) continue;
      if (skip.some((prefix) => path.startsWith(prefix))) continue;
      const source = await Deno.readTextFile(new URL(path, ROOT));
      for (const { line, literal } of findLiteralColors(path, source)) {
        lines.push(`${path}:${line}: ${literal}`);
      }
    }
  }
  return lines;
}

Deno.test("component CSS holds no literal colour outside the token-definition files", async () => {
  const folders = [...SCANNED, ...await templateUiFolders()];
  assertEquals(await violations(folders, NOT_YET_CLEAN), []);
});

Deno.test("stream A's folders are clean and never on the not-yet-clean list", async () => {
  for (const folder of ALWAYS_CLEAN) {
    assert(!NOT_YET_CLEAN.some((prefix) => folder.startsWith(prefix)), folder);
  }
  assertEquals(await violations(ALWAYS_CLEAN, []), []);
});

Deno.test("the scanner finds hex, colour functions and named colours in CSS text only", () => {
  const source = [
    'import { x } from "./red.ts";',
    "const BUTTON_CSS = `.a { color: #fff; background: rgb(0 0 0 / 0.5); border-color: red; }`;",
    "const label = `#123456 is not CSS here`;",
    "function panelCss(): string {",
    "  return `.b { outline-color: hsl(10 20% 30%); color: currentColor; background: transparent; }`;",
    "}",
    'element.style.background = "rebeccapurple";',
    'const jsx = <div style={{ color: "#abcdef" }} />;',
    "const ok = `.c { white-space: nowrap; color: var(--toy-color-text); }`;",
  ].join("\n");
  const found = findLiteralColors("widget.tsx", source).map((hit) => `${hit.line}:${hit.literal}`);
  assertEquals(found, ["2:#fff", "2:rgb(", "2:red", "5:hsl(", "7:rebeccapurple", "8:#abcdef"]);
});
