/**
 * Layering rules (invariant 8 and §2 of the M01 contract, invariant P10 and §15.3 of the M02
 * contract): the static import graph of `@toyart/engine` contains no three.js, no Rapier and no
 * `@toyart/editor`; core imports only core; style, input and physics import only core (physics no
 * npm, jsr or https module either: Rapier is loaded dynamically); procgen imports only core and assets (M11 §2);
 * animation imports only core and style; render imports only core, style and procgen (M03 §16.4);
 * ui imports only core, input, style and assets, net only core (M06 §2), and neither engine's nor
 * ui's static graph reaches Preact (M05 §2, §19.7). Dynamic imports (`isDynamic` in `deno info`) are allowed:
 * that is how render loads three.js, physics loads Rapier and engine loads the editor. A source scan
 * keeps every Rapier specifier in `packages/physics/` inside the one dynamic `import()` of
 * `src/backend/load_rapier.ts`, so not even a type-only edge can appear.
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
const physicsDir = new URL("packages/physics/", repoRoot);
const physicsDirHref = physicsDir.href;

/**
 * §2 (M03 §2, §16.4): the engine packages each middle package may import (besides itself). Render
 * reads animation's and physics' data by Component name or through the late-bound seam, never by
 * import (U10).
 */
const ALLOWED_PACKAGE_IMPORTS: Readonly<Record<string, readonly string[]>> = {
  style: ["core"],
  procgen: ["core", "assets"],
  input: ["core"],
  physics: ["core"],
  assets: ["core"],
  world: ["core", "assets", "style"],
  animation: ["core", "style", "assets"],
  render: ["core", "style", "procgen", "assets"],
  // M05 §2: ui reaches render through the UiProjector seam and Levels through setLoadingSource.
  ui: ["core", "input", "style", "assets"],
  // M06 §2: net imports core; M09 §2 adds world (replication spawns Prefabs); engine imports net.
  net: ["core", "world"],
  // M10 §2: the protocol DSL and the Game codegen import only core.
  protocol: ["core"],
  // M14 §2: audio reads style (Audio Feel), procgen (SFX Presets) and assets (clips).
  audio: ["core", "style", "procgen", "assets"],
};

/** `deno info --json` for a module (default: the engine's public module). */
async function engineInfo(module = "packages/engine/mod.ts"): Promise<Info> {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["info", "--json", module],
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
    if (from.startsWith(physicsDirHref)) {
      if (!to.startsWith(physicsDirHref) && !to.startsWith(coreDir)) {
        violations.push(
          `${from} -> ${to} (physics imports only physics and core, no npm statically)`,
        );
      }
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

/** True for the Rapier package, however it is spelled (npm:@dimforge/rapier3d-compat@x, node_modules paths). */
function isRapier(specifier: string): boolean {
  return /^npm:\/?@dimforge\/rapier3d-compat(@|\/|$)/.test(specifier) ||
    /\/node_modules\/(\.deno\/)?@dimforge[+/]rapier3d-compat[@/]/.test(specifier);
}

/** The Rapier specifier as a quoted module string ("..." or '...', subpaths included). */
const QUOTED_RAPIER = /["']@dimforge\/rapier3d-compat(\/[^"']*)?["']/;
/** The one allowed use: a dynamic import() of the package itself. */
const DYNAMIC_RAPIER_IMPORT = /\bimport\(\s*["']@dimforge\/rapier3d-compat["']\s*\)/g;
/** The only physics file allowed to name Rapier, and only inside a dynamic import(). */
const RAPIER_LOADER = "src/backend/load_rapier.ts";

/** Every .ts file under `dir` (recursive), as paths relative to it with forward slashes. */
async function typeScriptFiles(dir: URL, prefix = ""): Promise<string[]> {
  const files: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    const relative = prefix + entry.name;
    if (entry.isDirectory) {
      files.push(...await typeScriptFiles(new URL(`${entry.name}/`, dir), `${relative}/`));
    } else if (entry.name.endsWith(".ts")) {
      files.push(relative);
    }
  }
  return files;
}

/**
 * Quoted Rapier module specifiers in a physics source file other than the allowed dynamic import,
 * as "file:line: text" strings. Any `from "..."`, `import "..."`, `import type` or `export ... from`
 * naming the package is a static edge; only `load_rapier.ts` may contain `import("<specifier>")`.
 * Prose in comments that does not quote the specifier is fine.
 */
function rapierSpecifierViolations(file: string, source: string): string[] {
  const violations: string[] = [];
  const lines = source.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const checked = file === RAPIER_LOADER ? line.replace(DYNAMIC_RAPIER_IMPORT, "") : line;
    if (!QUOTED_RAPIER.test(checked)) continue;
    violations.push(`${file}:${i + 1}: ${line.trim()}`);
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

  const rapier = edges.filter(({ to }) => isRapier(to)).map(({ from, to }) => `${from} -> ${to}`);
  assertEquals(
    rapier,
    [],
    "Rapier must only be loaded through a dynamic import (no code or type edge)",
  );

  const editor = edges.filter(({ to }) => to.startsWith(editorDir))
    .map(({ from, to }) => `${from} -> ${to}`);
  assertEquals(editor, [], "@toyart/editor must only be loaded through a dynamic import");

  // M04 §2: neither the import tooling nor Vite enters the engine's static graph.
  const tooling = edges.filter(({ to }) => IMPORT_TOOLING.test(to))
    .map(({ from, to }) => `${from} -> ${to}`);
  assertEquals(tooling, [], "the import tooling and vite stay out of @toyart/engine");

  assertEquals(layeringViolations(edges), []);
});

/** M14 §2.3, I3: modules no eager module may import (the audio runtime and the SFX DSP). */
/** Lazy audio modules (M14 §2.3, M15 Invariant 2): the runtime, the SFX DSP, the sequencer, the MIDI parser. */
const LAZY_AUDIO_MODULES = [
  "packages/audio/runtime.ts",
  "packages/procgen/sfx.ts",
  "packages/procgen/music.ts",
  "packages/audio/src/midi/midi_parse.ts",
];

Deno.test("M14 §2.3, M15 Invariant 2: engine's static graph reaches no lazy audio module", async () => {
  const edges = staticEdges(await engineInfo());
  const lazy = edges.filter(({ to }) => LAZY_AUDIO_MODULES.some((module) => to.endsWith(module)))
    .map(({ from, to }) => `${from} -> ${to}`);
  assertEquals(
    lazy,
    [],
    "@toyart/audio/runtime, @toyart/procgen/sfx, @toyart/procgen/music and the MIDI parser load only through import()",
  );
  // The engine's lazy audio entry is the one place that imports them, behind a dynamic import.
  const entry = staticEdges(await engineInfo("packages/engine/src/audio/audio_lazy.ts"));
  for (const module of LAZY_AUDIO_MODULES) {
    assert(entry.some(({ to }) => to.endsWith(module)), `audio_lazy.ts imports ${module}`);
  }
});

/** Lazy co-op modules (M20 §2.2, §2.3, invariant 2): the driver and the engine's co-op runtime. */
const LAZY_COOP_MODULES = [
  "packages/input/local.ts",
  "packages/input/src/local/local_player_driver.ts",
  "packages/engine/src/local_coop/local_coop_runtime.ts",
  "packages/engine/src/local_coop/tick_framing.ts",
  "packages/engine/src/local_coop/keep_in_frame.ts",
  "packages/engine/src/local_coop/group_placement.ts",
  "packages/engine/src/local_coop/slot_spawns.ts",
  "packages/engine/src/local_coop/player_hud.ts",
  "packages/engine/src/local_coop/offscreen_arrows.ts",
  "packages/engine/src/local_coop/player_badges.ts",
  "packages/engine/src/local_coop/device_lost_prompt.ts",
  "packages/engine/src/local_coop/local_coop_room.ts",
];

Deno.test("M20 §2.3, invariant 2: engine's static graph reaches no lazy co-op module", async () => {
  const edges = staticEdges(await engineInfo());
  const lazy = edges.filter(({ to }) => LAZY_COOP_MODULES.some((module) => to.endsWith(module)))
    .map(({ from, to }) => `${from} -> ${to}`);
  assertEquals(
    lazy,
    [],
    "@toyart/input/local and the engine's co-op runtime load only through local_coop_lazy.ts",
  );
  // The runtime is the one place that imports the driver, behind the dynamic import.
  const entry = staticEdges(
    await engineInfo("packages/engine/src/local_coop/local_coop_runtime.ts"),
  );
  assert(entry.some(({ to }) => to.endsWith("packages/input/local.ts")), "the runtime imports it");
});

/** True for Preact and its signals packages, however they are spelled (M05 §2). */
function isPreact(specifier: string): boolean {
  return /^npm:\/?(preact|@preact\/signals(-core)?)(@|\/|$)/.test(specifier) ||
    /\/node_modules\/(\.deno\/)?(preact|@preact[+/]signals(-core)?)[@/]/.test(specifier);
}

Deno.test("M05 §19.7: neither engine's nor ui's static graph contains Preact", async () => {
  for (const module of ["packages/engine/mod.ts", "packages/ui/mod.ts"]) {
    const edges = staticEdges(await engineInfo(module));
    assert(edges.length > 1, `the graph of ${module} was walked`);
    const preact = edges.filter(({ to }) => isPreact(to)).map(({ from, to }) => `${from} -> ${to}`);
    assertEquals(preact, [], `${module} must reach Preact only through dynamic imports`);
  }
  assert(isPreact("npm:/preact@11.2.0/hooks"));
  assert(isPreact("npm:/@preact/signals@2.11.4"));
  assert(!isPreact("npm:/three@0.187.0/webgpu"));
});

/** npm packages of the import tooling and Vite, however they are spelled (M04 §2). */
const IMPORT_TOOLING =
  /(^npm:\/?|\/node_modules\/(\.deno\/)?)(@gltf-transform|meshoptimizer|ktx2-encoder|ktx-parse|draco3dgltf|ajv|vite)[@/+]/;

Deno.test("packages/physics names Rapier only in the dynamic import of load_rapier.ts", async () => {
  const violations: string[] = [];
  for (const file of await typeScriptFiles(physicsDir)) {
    const source = await Deno.readTextFile(new URL(file, physicsDir));
    violations.push(...rapierSpecifierViolations(file, source));
  }
  assertEquals(violations, []);
});

Deno.test("the Rapier source scan allows only the loader's dynamic import", () => {
  const dynamic = 'const module: unknown = await import("@dimforge/rapier3d-compat");';
  assertEquals(rapierSpecifierViolations(RAPIER_LOADER, dynamic), []);
  assertEquals(rapierSpecifierViolations("src/backend/rapier_backend.ts", dynamic).length, 1);
  assertEquals(
    rapierSpecifierViolations(
      RAPIER_LOADER,
      'import type { World } from "@dimforge/rapier3d-compat";',
    )
      .length,
    1,
  );
  assertEquals(
    rapierSpecifierViolations("src/x_test.ts", 'import RAPIER from "@dimforge/rapier3d-compat";')
      .length,
    1,
  );
  assertEquals(
    rapierSpecifierViolations(
      "src/y.ts",
      "export type { World } from '@dimforge/rapier3d-compat/x';",
    )
      .length,
    1,
  );
  assertEquals(
    rapierSpecifierViolations("src/z.ts", " * Types of `@dimforge/rapier3d-compat`."),
    [],
  );
  assert(isRapier("npm:/@dimforge/rapier3d-compat@0.21.0/rapier.mjs"));
  assert(
    isRapier("file:///repo/node_modules/.deno/@dimforge+rapier3d-compat@0.21.0/node_modules/x"),
  );
  assert(!isRapier("npm:/three@0.187.0/webgpu"));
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

Deno.test("a static npm or jsr import from physics is a violation; core is allowed", () => {
  const physics = `${physicsDirHref}mod.ts`;
  const helper = `${physicsDirHref}src/helper.ts`;
  const core = `${packagesDir}core/mod.ts`;
  const npm = "npm:/gl-matrix@3.4.3/esm/index.js";
  const jsr = "https://jsr.io/@std/assert/1.0.19/mod.ts";
  const imports = (...targets: string[]): InfoDependency[] =>
    targets.map((specifier) => ({ specifier, code: { specifier } }));
  const info: Info = {
    roots: [physics],
    redirects: {},
    modules: [
      { specifier: physics, dependencies: imports(helper, core) },
      { specifier: helper, dependencies: imports(npm, jsr) },
      { specifier: core, dependencies: [] },
    ],
  };
  const rule = "(physics imports only physics and core, no npm statically)";
  assertEquals(
    layeringViolations(staticEdges(info)).sort(),
    [
      `${helper} -> ${jsr} ${rule}`,
      `${helper} -> ${npm} ${rule}`,
    ].sort(),
  );
});
