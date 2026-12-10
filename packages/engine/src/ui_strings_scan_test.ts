/**
 * I15 (M05 §1): visible engine text is localized. No string literal is assigned to `textContent`,
 * a `label:` / `text:` / `title:` property, or an `aria-label` / `title` attribute (DOM or JSX)
 * under `packages/ui/src/widgets/`, `packages/engine/src/dev/`, `packages/engine/src/net/` (the
 * M09 connection Screens), `packages/engine/src/local_coop/` (M20 co-op HUD and prompts), `packages/engine/src/kit/` and
 * `packages/engine/src/screens/` (M16 prompts, dialogue and default Screens); those places take String Table
 * keys (`engine.*`) instead. Tests and benches are excluded; Console Command `doc` strings are API
 * documentation and are not matched. A template literal that starts with an interpolation (a
 * Bound's debug label such as `${label}.fill`) is computed, not literal text.
 *
 * Exempt: `dev/debug_overlay.ts`, the M01 DEV-08 diagnostics panel (FPS, draw calls, physics ms),
 * whose technical row names have no String Table keys (contract §15.2 note).
 *
 * @module
 */

import { assertEquals } from "@std/assert";

const repoRoot = new URL("../../../", import.meta.url);
const SCANNED = [
  "packages/ui/src/widgets/",
  "packages/engine/src/dev/",
  // M09 §11.4: the connection Screens.
  "packages/engine/src/net/",
  // M20 §4.4, §10: HUD panels, arrows, badges and the reconnect Screen.
  "packages/engine/src/local_coop/",
  // M16 §4, §13, §17: kit prompts and dialogue, and the default Screens.
  "packages/engine/src/kit/",
  "packages/engine/src/screens/",
];
/** Tests, benches, test support and error catalogs (developer text, not Player-facing). */
const EXCLUDED = /(_test|_bench|_kit|test_support|_errors)\.tsx?$/;
const EXEMPT = new Set(["packages/engine/src/dev/debug_overlay_panel.ts"]);

/** A string literal start: a quote, or a backtick not followed by an interpolation. */
const LITERAL = String.raw`(?:["']|\x60(?!\$\{))`;
const PATTERNS: readonly { readonly name: string; readonly pattern: RegExp }[] = [
  { name: "textContent", pattern: new RegExp(String.raw`\btextContent\s*=\s*${LITERAL}`) },
  {
    name: "label/text/title property",
    pattern: new RegExp(String.raw`\b(label|text|title)\s*:\s*${LITERAL}`),
  },
  {
    name: "aria-label/title attribute",
    pattern: new RegExp(String.raw`setAttribute\(\s*["'](aria-label|title)["']\s*,\s*${LITERAL}`),
  },
  { name: "JSX aria-label/title", pattern: /\s(aria-label|title)=["']/ },
];

/** Removes block and line comments (a `//` inside a string or URL is kept). */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/** Every scanned source file as repo-relative name and text. */
async function scannedSources(): Promise<{ name: string; source: string }[]> {
  const found: { name: string; source: string }[] = [];
  const walk = async (url: URL): Promise<void> => {
    for await (const entry of Deno.readDir(url)) {
      const child = new URL(entry.name + (entry.isDirectory ? "/" : ""), url);
      if (entry.isDirectory) await walk(child);
      else if (/\.tsx?$/.test(entry.name)) {
        found.push({
          name: child.href.slice(repoRoot.href.length),
          source: await Deno.readTextFile(child),
        });
      }
    }
  };
  for (const dir of SCANNED) await walk(new URL(dir, repoRoot));
  return found;
}

/** "file:line: kind" for every literal UI string in `source`. */
export function literalUiStrings(name: string, source: string): string[] {
  const problems: string[] = [];
  stripComments(source).split("\n").forEach((line, index) => {
    for (const { name: kind, pattern } of PATTERNS) {
      if (pattern.test(line)) problems.push(`${name}:${index + 1}: ${kind}`);
    }
  });
  return problems;
}

Deno.test("I15: widgets and dev panels assign no literal text to visible or accessible names", async () => {
  const sources = await scannedSources();
  assertEquals(sources.length > 10, true, "the scanned folders were walked");
  const problems = sources
    .filter(({ name }) => !EXCLUDED.test(name) && !EXEMPT.has(name))
    .flatMap(({ name, source }) => literalUiStrings(name, source));
  assertEquals(problems, []);
});

Deno.test("the I15 scan catches literals and leaves keys, docs and computed labels alone", () => {
  assertEquals(literalUiStrings("a.ts", `element.textContent = "Paused";`), [
    "a.ts:1: textContent",
  ]);
  assertEquals(literalUiStrings("b.ts", `show({ title: 'Quit?' })`), [
    "b.ts:1: label/text/title property",
  ]);
  assertEquals(literalUiStrings("c.ts", `button.setAttribute("aria-label", "Close");`), [
    "c.ts:1: aria-label/title attribute",
  ]);
  assertEquals(literalUiStrings("d.tsx", `<input aria-label="Command" />`), [
    "d.tsx:1: JSX aria-label/title",
  ]);
  assertEquals(literalUiStrings("e.ts", "ui.bind(f, { label: `${label}.fill` });"), []);
  assertEquals(literalUiStrings("f.ts", `{ name: "toast", doc: "Shows a toast.", text: key }`), []);
  assertEquals(literalUiStrings("g.tsx", `<input aria-label={t("engine.console.input")} />`), []);
  assertEquals(literalUiStrings("h.ts", `// title: "only a comment"`), []);
});
