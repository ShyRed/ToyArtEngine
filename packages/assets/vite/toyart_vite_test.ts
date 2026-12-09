/**
 * `toyartVite` (M07 §7.1): the plugin list a Game's vite.config.ts needs, in order, and the POSIX
 * path workaround around the Deno resolution plugin.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Plugin } from "vite";
import {
  PREBUNDLED_DEPENDENCIES,
  SIDE_EFFECT_FREE_MODULES,
  toyartVite,
  withPosixPaths,
} from "./toyart_vite.ts";

/** Calls a plugin's `handleHotUpdate` the way Vite does for a changed file. */
function hotUpdate(plugin: Plugin, file: string): unknown {
  const hook = plugin.handleHotUpdate as (context: { file: string }) => unknown;
  return hook({ file });
}

/** Calls a plugin's `configResolved` with the parts of a resolved config the content plugin reads. */
function resolveConfig(plugin: Plugin, root: string): void {
  const hook = plugin.configResolved as (config: unknown) => void;
  hook({ root, command: "serve", base: "/" });
}

/** Calls a plugin's `resolveId` hook with one specifier. */
function resolve(plugin: Plugin, specifier: string): Promise<unknown> {
  const hook = plugin.resolveId as (this: unknown, source: string) => Promise<unknown>;
  return hook.call({}, specifier);
}

Deno.test("toyartVite: Deno resolution first, then content, no-Game-server, Project HMR, prebundle, worker, lazy codec", () => {
  const plugins = toyartVite();
  const names = plugins.map((plugin) => plugin.name);
  assert(plugins.length >= 7, `expected the Deno plugins plus six, got ${names.join(", ")}`);
  assertEquals(names.slice(-6), [
    "toyart-content",
    "toyart-no-game-server",
    "toyart-project-hmr",
    "toyart-prebundle",
    "toyart-worker",
    "toyart-lazy-codec",
  ]);
  for (const name of names.slice(0, -6)) {
    assert(name.startsWith("deno"), `${name} comes from @deno/vite-plugin`);
  }
});

Deno.test("toyartVite: the dev server pre-bundles the engine's lazy dependencies", () => {
  const prebundle = toyartVite().find((plugin) => plugin.name === "toyart-prebundle")!;
  assertEquals(prebundle.apply, "serve");
  const config = (prebundle.config as () => { optimizeDeps: { include: string[] } })();
  assertEquals(config.optimizeDeps.include, [...PREBUNDLED_DEPENDENCIES]);
  for (const dependency of ["preact", "@dimforge/rapier3d-compat", "three/webgpu"]) {
    assert(config.optimizeDeps.include.includes(dependency), dependency);
  }
});

Deno.test("toyartVite: module workers are bundled as ES modules with Deno resolution (M11)", () => {
  const worker = toyartVite().find((plugin) => plugin.name === "toyart-worker")!;
  assertEquals(worker.apply, undefined);
  const config = (worker.config as () => {
    worker: { format: string; plugins: () => Plugin[] };
  })();
  assertEquals(config.worker.format, "es");
  const names = config.worker.plugins().map((plugin) => plugin.name);
  assert(names.length > 0 && names.every((name) => name.startsWith("deno")), names.join(", "));
});

Deno.test("every package an engine module imports lazily is pre-bundled", async () => {
  const packages = new URL("../../", import.meta.url);
  const lazy = new Set<string>();
  for await (const file of sourceFiles(packages)) {
    const text = await Deno.readTextFile(file);
    for (const match of text.matchAll(/import\(\s*"([^"]+)"\s*\)/g)) {
      const specifier = match[1];
      if (specifier.startsWith(".") || specifier.startsWith("@toyart/")) continue;
      lazy.add(specifier);
    }
  }
  assert(lazy.has("@dimforge/rapier3d-compat"), "the scan finds the physics engine's lazy import");
  const missing = [...lazy].filter((specifier) => !PREBUNDLED_DEPENDENCIES.includes(specifier));
  assertEquals(missing, [], "add these to PREBUNDLED_DEPENDENCIES in toyart_vite.ts");
});

/** Every non-test `.ts`/`.tsx` file under `directory`, skipping vendored code. */
async function* sourceFiles(directory: URL): AsyncGenerator<URL> {
  for await (const entry of Deno.readDir(directory)) {
    const url = new URL(entry.name + (entry.isDirectory ? "/" : ""), directory);
    if (entry.isDirectory) {
      if (entry.name === "vendor" || entry.name === "node_modules") continue;
      yield* sourceFiles(url);
    } else if (/\.tsx?$/.test(entry.name) && !/_test\.tsx?$/.test(entry.name)) {
      yield url;
    }
  }
}

Deno.test("toyartVite: builds mark the generated message codec free of side effects (M18 §2.3)", () => {
  const plugin = toyartVite().find((candidate) => candidate.name === "toyart-lazy-codec")!;
  assertEquals(plugin.apply, "build");
  const transform = plugin.transform as (code: string, id: string) => unknown;
  for (
    const id of [
      String.raw`D:\Game\.toyart\engine\packages\net\src\generated\protocol_codec.g.ts`,
      "/repo/packages/net/src/generated/protocol_codec.g.ts?v=1",
    ]
  ) {
    assertEquals(transform("code", id), { code: "code", map: null, moduleSideEffects: false });
  }
  assertEquals(transform("code", "/repo/packages/net/src/generated/protocol.g.ts"), null);
  assertEquals(SIDE_EFFECT_FREE_MODULES[0], "/net/src/generated/protocol_codec.g.ts");
  for (const end of SIDE_EFFECT_FREE_MODULES) {
    assertEquals(transform("code", `/repo/packages${end}`), {
      code: "code",
      map: null,
      moduleSideEffects: false,
    });
  }
});

Deno.test("toyartVite({ editor: true }) defines VITE_TOYART_EDITOR for builds only (M08 §3.2)", () => {
  assertEquals(
    toyartVite().some((plugin) => plugin.name === "toyart-editor-build"),
    false,
    "no editor flag by default",
  );
  const editor = toyartVite({ editor: true }).find((plugin) =>
    plugin.name === "toyart-editor-build"
  )!;
  assertEquals(editor.apply, "build");
  const config = (editor.config as () => { define: Record<string, string> })();
  assertEquals(config.define, { "import.meta.env.VITE_TOYART_EDITOR": '"true"' });
});

Deno.test("toyartVite: the content plugin serves the Content Folder, 'content' by default", () => {
  const defaults = toyartVite().find((plugin) => plugin.name === "toyart-content")!;
  resolveConfig(defaults, "/game");
  assertEquals(hotUpdate(defaults, "/game/content/levels/start.level.json"), []);
  assertEquals(hotUpdate(defaults, "/game/src/main.ts"), undefined);

  const custom = toyartVite({ content: "data" }).find((plugin) =>
    plugin.name === "toyart-content"
  )!;
  resolveConfig(custom, "/game");
  assertEquals(hotUpdate(custom, "/game/data/levels/start.level.json"), []);
  assertEquals(hotUpdate(custom, "/game/content/levels/start.level.json"), undefined);
});

Deno.test("withPosixPaths: Windows paths get forward slashes; other results are unchanged", async () => {
  const answers: Record<string, string | { id: string; external: boolean } | null> = {
    plain: "C:\\repo\\packages\\core\\mod.ts",
    object: { id: "D:\\game\\client\\main.ts", external: false },
    deno: "\0deno::C:\\repo\\mod.ts",
    posix: "/repo/packages/core/mod.ts",
    none: null,
  };
  const fake: Plugin = {
    name: "fake-resolver",
    resolveId: (source: string) => Promise.resolve(answers[source]),
  };
  const [wrapped] = withPosixPaths([fake]);
  assertEquals(wrapped.name, "fake-resolver");
  assertEquals(await resolve(wrapped, "plain"), "C:/repo/packages/core/mod.ts");
  assertEquals(await resolve(wrapped, "object"), { id: "D:/game/client/main.ts", external: false });
  assertEquals(await resolve(wrapped, "deno"), "\0deno::C:\\repo\\mod.ts");
  assertEquals(await resolve(wrapped, "posix"), "/repo/packages/core/mod.ts");
  assertEquals(await resolve(wrapped, "none"), null);
});

Deno.test("withPosixPaths: a plugin without a resolveId function is passed through as is", () => {
  const plain: Plugin = { name: "no-resolver" };
  assertEquals(withPosixPaths([plain])[0], plain);
});
