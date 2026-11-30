/**
 * Editor layering (M08 §1 E1, E7; §2; §21.2): the editor never imports `@toyart/engine` or three.js
 * (static or dynamic), and the engine names `@toyart/editor` only in the one dynamic `import()` of
 * `editor_loader.ts`, behind the literal condition Vite folds away in production builds without
 * the opt-in. That the engine's static graph never reaches the editor is checked in
 * `layering_test.ts`.
 *
 * Needs --allow-read and --allow-run=deno.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

interface InfoDependency {
  readonly code?: { readonly specifier?: string };
  readonly type?: { readonly specifier?: string };
}
interface Info {
  readonly modules: readonly {
    readonly specifier: string;
    readonly dependencies?: readonly InfoDependency[];
  }[];
}

const repoRoot = new URL("../../../../", import.meta.url);
const engineDir = new URL("packages/engine/", repoRoot);
const editorDirHref = new URL("packages/editor/", repoRoot).href;
const engineDirHref = engineDir.href;

/** `deno info --json` of the editor's public module. */
async function editorInfo(): Promise<Info> {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["info", "--json", "packages/editor/mod.ts"],
    cwd: repoRoot,
    stdout: "piped",
    stderr: "piped",
  }).output();
  assertEquals(code, 0, new TextDecoder().decode(stderr));
  return JSON.parse(new TextDecoder().decode(stdout));
}

/** True for three.js, however it is spelled. */
function isThree(specifier: string): boolean {
  return /^npm:\/?three(@|\/|$)/.test(specifier) ||
    /\/node_modules\/(\.deno\/)?three[@/]/.test(specifier);
}

/**
 * The modules the editor loads at run time: everything reachable from its public module through
 * code imports (static and dynamic). Type-only imports (`import type` of `@toyart/render` and
 * `@toyart/physics`) are erased and load nothing.
 */
function runtimeModules(info: Info, root: string): Set<string> {
  const bySpecifier = new Map(info.modules.map((module) => [module.specifier, module]));
  const reached = new Set<string>([root]);
  const queue = [root];
  while (queue.length > 0) {
    const module = bySpecifier.get(queue.pop()!);
    for (const dependency of module?.dependencies ?? []) {
      const target = dependency.code?.specifier;
      if (target === undefined || reached.has(target)) continue;
      reached.add(target);
      queue.push(target);
    }
  }
  return reached;
}

Deno.test("E7: the editor's import graph (dynamic imports too) has no engine and no three.js", async () => {
  const info = await editorInfo();
  const fromEditor = info.modules.filter((module) => module.specifier.startsWith(editorDirHref));
  assert(fromEditor.length > 0, "the editor's modules were listed");
  const loaded = runtimeModules(info, new URL("mod.ts", editorDirHref).href);
  const violations: string[] = [];
  for (const module of info.modules) {
    const ownModule = module.specifier.startsWith(editorDirHref);
    if (!ownModule && !loaded.has(module.specifier)) continue;
    for (const dependency of module.dependencies ?? []) {
      // The editor's own files name neither, not even as types; loaded modules never load them.
      const targets = ownModule
        ? [dependency.code?.specifier, dependency.type?.specifier]
        : [dependency.code?.specifier];
      for (const target of targets) {
        if (target === undefined) continue;
        if (target.startsWith(engineDirHref)) violations.push(`${module.specifier} -> ${target}`);
        if (isThree(target)) violations.push(`${module.specifier} -> ${target} (three.js)`);
      }
    }
  }
  assertEquals(violations, []);
  assert(
    [...loaded].every((specifier) => !specifier.includes("/packages/render/")),
    "render is imported for types only",
  );
});

/** The literal gate of `loadEditorModule` (comments removed, whitespace collapsed). */
const EDITOR_GATE_PARTS = [
  "import.meta.env?.DEV !== false",
  'import.meta.env?.VITE_TOYART_AUTOMATION === "true"',
  'import.meta.env?.VITE_TOYART_EDITOR === "true"',
];

/** Every .ts file under `dir`, relative paths with forward slashes. */
async function sources(dir: URL, prefix = ""): Promise<{ name: string; source: string }[]> {
  const found: { name: string; source: string }[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (entry.isDirectory) {
      found.push(...await sources(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`));
    } else if (/\.tsx?$/.test(entry.name) && !/_test\.tsx?$/.test(entry.name)) {
      found.push({
        name: `${prefix}${entry.name}`,
        source: await Deno.readTextFile(new URL(entry.name, dir)),
      });
    }
  }
  return found;
}

/** Sites in `source` that name the editor package outside the gated dynamic import. */
export function editorImportViolations(name: string, source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const violations: string[] = [];
  for (const match of code.matchAll(/["']@toyart\/editor(\/[^"']*)?["']/g)) {
    const before = code.slice(0, match.index);
    const dynamic = /\bimport\(\s*$/.test(before);
    if (!dynamic) {
      violations.push(`${name}: names @toyart/editor outside a dynamic import()`);
      continue;
    }
    const condition = before.slice(before.lastIndexOf("if (")).replace(/\s+/g, " ");
    if (!EDITOR_GATE_PARTS.every((part) => condition.includes(part))) {
      violations.push(`${name}: import("@toyart/editor") outside the literal editor gate`);
    }
  }
  return violations;
}

Deno.test("E1: the engine names @toyart/editor only in the gated dynamic import", async () => {
  const found = await sources(engineDir);
  const violations = found.flatMap(({ name, source }) => editorImportViolations(name, source));
  assertEquals(violations, []);
  const loaders = found.filter(({ source }) => source.includes('import("@toyart/editor")'));
  assertEquals(loaders.map(({ name }) => name), ["src/editor/editor_loader.ts"]);
});

Deno.test("the editor import scan rejects static imports and ungated dynamic imports", () => {
  assertEquals(
    editorImportViolations("a.ts", 'import { startEditor } from "@toyart/editor";').length,
    1,
  );
  assertEquals(
    editorImportViolations("b.ts", 'async function f() { await import("@toyart/editor"); }')
      .length,
    1,
  );
  const gated = `if (\n  ${
    EDITOR_GATE_PARTS.join(" ||\n  ")
  }\n) {\n  await import("@toyart/editor");\n}`;
  assertEquals(editorImportViolations("c.ts", gated), []);
});
