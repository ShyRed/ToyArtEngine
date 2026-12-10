/**
 * The UI motion scan (UI-23, M22 contract §14 and invariant 4): every `@keyframes` block and every
 * `transition` / `transition-property` declaration in the CSS of `@toyart/ui` (its source files,
 * tests and benches excluded) may only name `transform`, `opacity`, `visibility`, a registered
 * animated token (`ANIMATED_TOKENS`, §3.6) or, in a rule whose selector is a focus state,
 * `box-shadow`. The scan reads the source text: CSS lives in template literals, so `${…}`
 * placeholders are skipped as values.
 *
 * @module
 */

import { assertEquals } from "@std/assert";

/** The package's source root. */
const SOURCE = new URL("../../", import.meta.url);

/** Properties that may always animate (invariant 4; `translate`, `rotate` and `scale` are transforms). */
const ALWAYS = new Set([
  "transform",
  "translate",
  "rotate",
  "scale",
  "opacity",
  "visibility",
  "none",
]);

/** The animated tokens of the contract (§3.6), used when `theme/tokens.ts` is not there yet. */
const CONTRACT_ANIMATED_TOKENS = ["--toy-button-bg", "--toy-hud-fill", "--toy-focus-ring-color"];

/** `ANIMATED_TOKENS` from `theme/tokens.ts` when present, plus the contract's minimum. */
async function animatedTokens(): Promise<Set<string>> {
  const names = new Set(CONTRACT_ANIMATED_TOKENS);
  const url = new URL("../../theme/tokens.ts", import.meta.url).href;
  try {
    const module = await import(url) as {
      ANIMATED_TOKENS?: readonly { readonly name: string }[];
    };
    for (const token of module.ANIMATED_TOKENS ?? []) names.add(token.name);
  } catch {
    // Not there yet: the contract's list.
  }
  return names;
}

/** Every non-test `.ts` / `.tsx` file under the directory `dir` (a URL ending in "/"). */
async function sourceFiles(dir: URL): Promise<URL[]> {
  const files: URL[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (entry.isDirectory) files.push(...await sourceFiles(new URL(`${entry.name}/`, dir)));
    else if (/\.tsx?$/.test(entry.name) && !/_(test|bench)\.tsx?$/.test(entry.name)) {
      files.push(new URL(entry.name, dir));
    }
  }
  return files;
}

/** The text of the block that opens at `open` (index of `{`), without the braces. */
function blockAt(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** Top-level comma split (commas inside parentheses stay). */
function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char === "(" || char === "{") depth++;
    else if (char === ")" || char === "}") depth--;
    else if (char === "," && depth === 0) {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

/** The animated properties a `transition` value names. */
function transitionProperties(value: string, shorthand: boolean): string[] {
  return splitTopLevel(value).map((item) => shorthand ? item.split(/\s+/)[0] : item)
    .filter((name) => !name.startsWith("${") && !/^\d/.test(name));
}

/** The selector of the rule whose block holds `index` (text after the previous `}` or backtick). */
function selectorBefore(text: string, index: number): string {
  const open = text.lastIndexOf("{", index);
  let start = Math.max(text.lastIndexOf("}", open), text.lastIndexOf("`", open));
  if (start < 0) start = 0;
  return text.slice(start + 1, open);
}

/** One finding: file, line and what is wrong. */
interface Finding {
  readonly file: string;
  readonly line: number;
  readonly problem: string;
}

/** Scans one file's text. */
export function scanMotion(file: string, text: string, tokens: ReadonlySet<string>): Finding[] {
  const findings: Finding[] = [];
  const lineOf = (index: number) => text.slice(0, index).split("\n").length;
  const allowed = (name: string, selector: string) =>
    ALWAYS.has(name) || tokens.has(name) || (name === "box-shadow" && selector.includes(":focus"));

  for (const match of text.matchAll(/@keyframes\s+[\w$-{}]+\s*\{/g)) {
    const body = blockAt(text, match.index + match[0].length - 1);
    for (const declaration of body.matchAll(/([a-z-]+)\s*:/g)) {
      const name = declaration[1];
      if (!ALWAYS.has(name) && !tokens.has(name)) {
        findings.push({ file, line: lineOf(match.index), problem: `@keyframes animates ${name}` });
      }
    }
  }
  for (
    const match of text.matchAll(
      /(?<![\w-])(transition(?:-property)?)\s*:\s*((?:\$\{[^}]*\}|[^;}`\n])+)/g,
    )
  ) {
    const selector = selectorBefore(text, match.index);
    for (const name of transitionProperties(match[2], match[1] === "transition")) {
      if (!allowed(name, selector)) {
        findings.push({ file, line: lineOf(match.index), problem: `transition of ${name}` });
      }
    }
  }
  return findings;
}

Deno.test("scanMotion flags layout properties and allows transform, opacity, tokens and focus shadows", () => {
  const tokens = new Set(["--toy-hud-fill"]);
  const css = "`.a { transition: transform 1s cubic-bezier(0, 1, 0, 1), opacity 1s; }\n" +
    ".b:focus-visible { transition: box-shadow 60ms; }\n.c { transition: box-shadow 60ms; }\n" +
    ".d { transition: --toy-hud-fill 1s; transition-property: width, opacity; }\n" +
    "@keyframes x { 50% { transform: scale(2); } to { height: 0; } }`";
  assertEquals(scanMotion("f.ts", css, tokens).map((finding) => finding.problem), [
    "@keyframes animates height",
    "transition of box-shadow",
    "transition of width",
  ]);
});

Deno.test("UI motion animates transform, opacity, visibility, animated tokens and focus shadows only", async () => {
  const tokens = await animatedTokens();
  const findings: Finding[] = [];
  for (const file of await sourceFiles(SOURCE)) {
    const name = file.href.slice(SOURCE.href.length);
    findings.push(...scanMotion(name, await Deno.readTextFile(file), tokens));
  }
  assertEquals(
    findings.filter((finding) => !PENDING.has(`${finding.file}: ${finding.problem}`))
      .map((finding) => `${finding.file}:${finding.line}: ${finding.problem}`),
    [],
  );
});

/**
 * Findings in files of other M22 streams that their restyle removes (`file: problem`). The M16
 * button press transitions its `box-shadow` in `base_css.ts`, which the token restyle (§3.6, the
 * buttons transition `--toy-button-bg`) replaces; delete the entry once it is gone.
 */
const PENDING = new Set(["overlay/base_css.ts: transition of box-shadow"]);
