/**
 * The contracts' Component and event definitions cannot drift from core's field builders
 * (M03 contract §16.2, M04 §17.3): every `defineComponent(...)` / `defineEvent(...)` statement in a
 * fenced `ts` block of each file in {@link CONTRACTS} is extracted and type-checked against
 * `@toyart/core` with `deno check` (the few non-core imports are stubbed).
 *
 * Needs --allow-read, --allow-write (a temp file) and --allow-run=deno.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

const repoRoot = new URL("../../", import.meta.url);
/** Each contract with the least number of definitions its snippets must contain. */
const CONTRACTS: readonly { readonly file: string; readonly minimum: number }[] = [
  // §4.5 zones, §4.6 override, §4.9 event, §7.1 readability, §9 cutouts/particles/tufts, §10.2 feel.
  { file: "docs/architecture/m03-runtime-api.md", minimum: 18 },
  // §4.3 uid, §6.7 spawnPoint/atSpawnPoint/levelPortal, §12.1 model, §13.1 animator/animatorPose,
  // §13.4 animationEvent, §16.4 mover.
  { file: "docs/architecture/m04-runtime-api.md", minimum: 9 },
];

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
        let close = i + 1;
        while (close < source.length && source[close] !== char) {
          close += source[close] === "\\" ? 2 : 1; // skip escaped characters ('Entity\'s')
        }
        i = close;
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

Deno.test("the extractor skips escaped quotes inside strings", () => {
  const found = definitionStatements(
    "const U = defineComponent(\"uid\", { doc: 'The Entity\\'s id (x)', fields: {} });",
  );
  assertEquals(found.length, 1);
  assert(found[0].endsWith("fields: {} });"), found[0]);
});

Deno.test("every Component and event definition in the M03 and M04 contracts type-checks against core", async () => {
  const statements: string[] = [];
  for (const contract of CONTRACTS) {
    const markdown = (await Deno.readTextFile(new URL(contract.file, repoRoot)))
      .replaceAll("\r\n", "\n");
    const found = tsBlocks(markdown).flatMap(definitionStatements);
    assert(found.length >= contract.minimum, `${contract.file}: found ${found.length} definitions`);
    statements.push(...found);
  }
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
