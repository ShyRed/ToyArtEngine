/**
 * The M03 contract's Component and event definitions cannot drift from core's field builders
 * (M03 contract §16.2): every `defineComponent(...)` / `defineEvent(...)` statement in a fenced `ts`
 * block of docs/architecture/m03-runtime-api.md is extracted and type-checked against
 * `@toyart/core` with `deno check` (the few non-core imports are stubbed).
 *
 * Needs --allow-read, --allow-write (a temp file) and --allow-run=deno.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

const repoRoot = new URL("../../", import.meta.url);
const CONTRACT = new URL("docs/architecture/m03-runtime-api.md", repoRoot);

/** Stand-ins for the non-core names the snippets use (shape-compatible with the real ones). */
const PRELUDE = `import { defineComponent, defineEvent, field } from "@toyart/core";
const MATERIAL_FAMILIES = ["vinyl", "paper", "felt"] as const;
const PARTICLE_PRESET_NAMES = ["collectBurst", "smoke", "dustMotes"] as const;
`;

/** The fenced ts blocks of a markdown text. */
export function tsBlocks(markdown: string): string[] {
  return [...markdown.matchAll(/```ts\n([\s\S]*?)```/g)].map((match) => match[1]);
}

/**
 * Every `const X = defineComponent(...)` / `defineEvent(...)` statement in `source`, without
 * `export`, found by balancing parentheses from the call (strings and comments are skipped).
 */
export function definitionStatements(source: string): string[] {
  const statements: string[] = [];
  const pattern = /(?:export\s+)?const\s+(\w+)\s*=\s*(defineComponent|defineEvent)\(/g;
  for (const match of source.matchAll(pattern)) {
    const start = match.index ?? 0;
    let depth = 0;
    let end = -1;
    for (let i = start + match[0].length - 1; i < source.length; i++) {
      const char = source[i];
      if (char === '"' || char === "'" || char === "`") {
        const close = source.indexOf(char, i + 1);
        i = close < 0 ? source.length : close;
        continue;
      }
      if (char === "/" && source[i + 1] === "/") {
        const newline = source.indexOf("\n", i);
        i = newline < 0 ? source.length : newline;
        continue;
      }
      if (char === "/" && source[i + 1] === "*") {
        const close = source.indexOf("*/", i + 2);
        i = close < 0 ? source.length : close + 1;
        continue;
      }
      if (char === "(") depth++;
      if (char === ")") {
        depth--;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end > 0) statements.push(source.slice(start, end).replace(/^export\s+/, "") + ";");
  }
  return statements;
}

Deno.test("the extractor finds definitions and balances nested parentheses", () => {
  const found = definitionStatements(
    'export const A = defineComponent("a", { doc: "x (y)", fields: { n: field.number({}) } });\n' +
      'const B = defineEvent("b", { doc: "z", fields: {} }); // )',
  );
  assertEquals(found.length, 2);
  assert(found[0].startsWith("const A = defineComponent("));
  assert(found[0].endsWith("});"));
});

Deno.test("every Component and event definition in the M03 contract type-checks against core", async () => {
  const markdown = (await Deno.readTextFile(CONTRACT)).replaceAll("\r\n", "\n");
  const statements = tsBlocks(markdown).flatMap(definitionStatements);
  // §4.5 zones, §4.6 override, §4.9 event, §7.1 readability, §9 cutouts/particles/tufts, §10.2 feel.
  assert(statements.length >= 18, `found ${statements.length} definitions`);
  const body = PRELUDE + statements.map((statement) => `{\n${statement}\n}`).join("\n");
  const dir = await Deno.makeTempDir({ prefix: "toyart_contract_snippets_" });
  const file = `${dir}/snippets.ts`;
  try {
    await Deno.writeTextFile(file, body);
    const { code, stderr } = await new Deno.Command(Deno.execPath(), {
      args: [
        "check",
        "--quiet",
        "--config",
        new URL("deno.json", repoRoot).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
        file,
      ],
      cwd: repoRoot,
      stdout: "piped",
      stderr: "piped",
    }).output();
    assertEquals(code, 0, new TextDecoder().decode(stderr));
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
});
