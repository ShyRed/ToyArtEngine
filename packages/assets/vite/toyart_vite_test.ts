/**
 * `toyartVite` (M07 §7.1): the plugin list a Game's vite.config.ts needs, in order, and the POSIX
 * path workaround around the Deno resolution plugin.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Plugin } from "vite";
import { toyartVite, withPosixPaths } from "./toyart_vite.ts";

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

Deno.test("toyartVite: Deno resolution first, then content, no-Game-server and Project HMR", () => {
  const plugins = toyartVite();
  const names = plugins.map((plugin) => plugin.name);
  assert(plugins.length >= 4, `expected the Deno plugins plus three, got ${names.join(", ")}`);
  assertEquals(names.slice(-3), ["toyart-content", "toyart-no-game-server", "toyart-project-hmr"]);
  for (const name of names.slice(0, -3)) {
    assert(name.startsWith("deno"), `${name} comes from @deno/vite-plugin`);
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
