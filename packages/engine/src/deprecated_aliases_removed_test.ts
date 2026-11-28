/**
 * M04 §14.4: the aliases deprecated "until M04" in M03 §19 are gone: `selectActiveCamera` and
 * `activeCameraYawDeg` from `@toyart/render` and `@toyart/engine`, and `StyleRegistry.register` (the
 * alias of `registerLayer`). Their replacements stay.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import * as engine from "../mod.ts";
import * as render from "@toyart/render";

const REMOVED = ["selectActiveCamera", "activeCameraYawDeg"] as const;

Deno.test("the deprecated camera aliases are not exported by render or engine", () => {
  for (const name of REMOVED) {
    assertEquals(name in render, false, `@toyart/render still exports ${name}`);
    assertEquals(name in engine, false, `@toyart/engine still exports ${name}`);
  }
  assert("selectUsedCamera" in engine && "usedCameraYawDeg" in engine, "replacements stay");
});

Deno.test("StyleRegistry has registerLayer and no register alias", async () => {
  const game = engine.createGame({ headless: true });
  try {
    await game.start();
    const registry = game.style.registry as unknown as Record<string, unknown>;
    assertEquals(typeof registry.registerLayer, "function");
    assertEquals("register" in registry, false);
  } finally {
    game.stop();
  }
});
