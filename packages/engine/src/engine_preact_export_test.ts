/**
 * M05 §14, §16.5: `@toyart/engine/preact` re-exports exactly the five runtime names of
 * `@toyart/ui/preact` (the `<toy-glyph>` JSX augmentation is type-only), and `@toyart/engine`'s
 * `mod.ts` reaches Preact only through dynamic imports (the dev panels), so a Game that never
 * imports the subpath ships no Preact.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import * as engine from "../mod.ts";
import * as enginePreact from "../preact.ts";
import * as uiPreact from "@toyart/ui/preact";

const FIVE = ["UiProvider", "boundSignal", "mountPreact", "useBound", "useUi"];

Deno.test("@toyart/engine/preact re-exports the five names of @toyart/ui/preact unchanged", async () => {
  assertEquals(Object.keys(enginePreact).sort(), FIVE);
  assertEquals(Object.keys(uiPreact).sort(), FIVE);
  for (const name of FIVE) {
    assertStrictEquals(
      (enginePreact as Record<string, unknown>)[name],
      (uiPreact as Record<string, unknown>)[name],
    );
    assertEquals(name in engine, false, `mod.ts must not export ${name}`);
  }
  const config = JSON.parse(await Deno.readTextFile(new URL("../deno.json", import.meta.url)));
  assertEquals(config.exports["./preact"], "./preact.ts");
});

/** The parts of `deno info --json` this test reads. */
interface Info {
  readonly roots: readonly string[];
  readonly redirects: Readonly<Record<string, string>>;
  readonly modules: readonly {
    readonly specifier: string;
    readonly dependencies?: readonly {
      readonly isDynamic?: boolean;
      readonly code?: { readonly specifier: string };
      readonly type?: { readonly specifier: string };
    }[];
  }[];
}

/** Every module reachable from the roots without crossing a dynamic import. */
function staticModules(info: Info): Set<string> {
  const modules = new Map(info.modules.map((m) => [m.specifier, m]));
  const resolve = (specifier: string) => info.redirects[specifier] ?? specifier;
  const reached = new Set(info.roots.map(resolve));
  const queue = [...reached];
  while (queue.length > 0) {
    for (const dependency of modules.get(queue.shift()!)?.dependencies ?? []) {
      if (dependency.isDynamic) continue;
      for (const target of [dependency.code?.specifier, dependency.type?.specifier]) {
        if (target === undefined || reached.has(resolve(target))) continue;
        reached.add(resolve(target));
        queue.push(resolve(target));
      }
    }
  }
  return reached;
}

const PREACT = /(^npm:\/?|\/node_modules\/(\.deno\/)?)(preact|@preact[+/]signals(-core)?)[@/]/;

Deno.test("deno info packages/engine/mod.ts: no Preact without crossing a dynamic import", async () => {
  const { code, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["info", "--json", "mod.ts"],
    cwd: new URL("..", import.meta.url),
    stdout: "piped",
    stderr: "piped",
  }).output();
  assertEquals(code, 0, new TextDecoder().decode(stderr));
  const info: Info = JSON.parse(new TextDecoder().decode(stdout));
  const reached = [...staticModules(info)];
  assertEquals(reached.length > 10, true, "the graph was walked");
  assertEquals(reached.filter((specifier) => PREACT.test(specifier)), []);
  const panels = info.modules.some((m) => m.specifier.includes("/dev/panels/mount_dev_panels"));
  assertEquals(panels, true, "the dev panels stay reachable through their dynamic import");
});
