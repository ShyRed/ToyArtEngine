/**
 * Layering rules (invariant 8 and §2): the static import graph of `@toyart/engine` contains no
 * three.js and no `@toyart/editor`; core imports only core; style and input import only core; render
 * and animation import only core and style. Dynamic imports (`isDynamic` in `deno info`) are allowed:
 * that is how render loads three.js and engine loads the editor.
 *
 * The rules are checked on every static import edge, not only on the first path that reaches a
 * module, so a forbidden import of a module that is also reached another way is still caught.
 *
 * Needs --allow-read and --allow-run=deno.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";

interface InfoDependency {
  readonly specifier: string;
  readonly code?: { readonly specifier?: string };
  readonly type?: { readonly specifier?: string };
  readonly isDynamic?: boolean;
}
interface InfoModule {
  readonly specifier: string;
  readonly dependencies?: readonly InfoDependency[];
}
interface Info {
  readonly roots: readonly string[];
  readonly modules: readonly InfoModule[];
  readonly redirects: Readonly<Record<string, string>>;
}

const repoRoot = new URL("../../../", import.meta.url);
const packagesDir = new URL("packages/", repoRoot).href;
const coreDir = new URL("packages/core/", repoRoot).href;
const editorDir = new URL("packages/editor/", repoRoot).href;

/** §2: the engine packages each middle package may import (besides itself). */
const ALLOWED_PACKAGE_IMPORTS: Readonly<Record<string, readonly string[]>> = {
  style: ["core"],
  input: ["core"],
  animation: ["core", "style"],
  render: ["core", "style"],
};

/** `deno info --json` for the engine's public module. */
async function engineInfo(): Promise<Info> {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["info", "--json", "packages/engine/mod.ts"],
    cwd: repoRoot,
    stdout: "piped",
    stderr: "piped",
  }).output();
  assertEquals(code, 0, new TextDecoder().decode(stderr));
  return JSON.parse(new TextDecoder().decode(stdout));
}

/** One static import: `from` imports `to` (both resolved specifiers). */
interface ImportEdge {
  readonly from: string;
  readonly to: string;
}

/**
 * Every static (non-dynamic) import edge among the modules reachable from the roots, code and type
 * imports alike. A module imported from several places yields one edge per importer.
 */
function staticEdges(info: Info): ImportEdge[] {
  const modules = new Map(info.modules.map((m) => [m.specifier, m]));
  const resolve = (specifier: string) => info.redirects[specifier] ?? specifier;
  const reached = new Set(info.roots.map(resolve));
  const queue = [...reached];
  const edges: ImportEdge[] = [];
  while (queue.length > 0) {
    const from = queue.shift()!;
    for (const dependency of modules.get(from)?.dependencies ?? []) {
      if (dependency.isDynamic) continue;
      for (const target of [dependency.code?.specifier, dependency.type?.specifier]) {
        if (target === undefined) continue;
        const to = resolve(target);
        edges.push({ from, to });
        if (reached.has(to)) continue;
        reached.add(to);
        queue.push(to);
      }
    }
  }
  return edges;
}

/** The engine package a specifier belongs to ("core", "render", ...), or undefined. */
function packageOf(specifier: string): string | undefined {
  if (!specifier.startsWith(packagesDir)) return undefined;
  return specifier.slice(packagesDir.length).split("/")[0];
}

/** Every edge that breaks a layering rule, as "importer -> imported (rule)". */
function layeringViolations(edges: readonly ImportEdge[]): string[] {
  const violations: string[] = [];
  for (const { from, to } of edges) {
    if (from.startsWith(coreDir)) {
      if (!to.startsWith(coreDir)) violations.push(`${from} -> ${to} (core imports only core)`);
      continue;
    }
    const importer = packageOf(from);
    const allowed = importer === undefined ? undefined : ALLOWED_PACKAGE_IMPORTS[importer];
    const imported = packageOf(to);
    if (allowed === undefined || imported === undefined || imported === importer) continue;
    if (!allowed.includes(imported)) {
      violations.push(`${from} -> ${to} (${importer} imports only ${allowed.join(", ")})`);
    }
  }
  return violations;
}

/** True for the three.js package, however it is spelled (npm:three@x, npm:/three@x/webgpu, ...). */
function isThree(specifier: string): boolean {
  return /^npm:\/?three(@|\/|$)/.test(specifier) ||
    /\/node_modules\/(\.deno\/)?three[@/]/.test(specifier);
}

Deno.test("engine's static import graph has no three.js, no editor, and keeps the §2 layers", async () => {
  const edges = staticEdges(await engineInfo());
  assert(edges.length > 1, "the graph was walked");

  const three = edges.filter(({ to }) => isThree(to)).map(({ from, to }) => `${from} -> ${to}`);
  assertEquals(three, [], "three.js must only be loaded through a dynamic import");

  const editor = edges.filter(({ to }) => to.startsWith(editorDir))
    .map(({ from, to }) => `${from} -> ${to}`);
  assertEquals(editor, [], "@toyart/editor must only be loaded through a dynamic import");

  assertEquals(layeringViolations(edges), []);
});

Deno.test("a forbidden import is caught even when another package reaches the module first", () => {
  // engine/mod.ts reaches style/mod.ts first; a core module importing it must still be reported.
  const engine = `${packagesDir}engine/mod.ts`;
  const core = `${packagesDir}core/mod.ts`;
  const world = `${packagesDir}core/src/ecs/world.ts`;
  const style = `${packagesDir}style/mod.ts`;
  const input = `${packagesDir}input/mod.ts`;
  const imports = (...targets: string[]): InfoDependency[] =>
    targets.map((specifier) => ({ specifier, code: { specifier } }));
  const info: Info = {
    roots: [engine],
    redirects: {},
    modules: [
      { specifier: engine, dependencies: imports(style, core, input) },
      { specifier: core, dependencies: imports(world) },
      { specifier: world, dependencies: [{ specifier: style, type: { specifier: style } }] },
      { specifier: style, dependencies: imports(input) },
      { specifier: input, dependencies: [] },
    ],
  };
  assertEquals(layeringViolations(staticEdges(info)).sort(), [
    `${world} -> ${style} (core imports only core)`,
    `${style} -> ${input} (style imports only core)`,
  ]);
});
