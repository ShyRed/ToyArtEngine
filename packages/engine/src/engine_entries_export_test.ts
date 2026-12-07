/**
 * The opt-in entries (M16 contract §2.1): `@toyart/engine/kit`, `/screens` and `/testing` are
 * registered in the package exports and export their contract surface.
 *
 * Needs --allow-read (deno.json).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import * as kit from "@toyart/engine/kit";
import * as screens from "@toyart/engine/screens";
import * as testing from "@toyart/engine/testing";

Deno.test("packages/engine/deno.json exports kit, screens and testing", async () => {
  const config = JSON.parse(
    await Deno.readTextFile(new URL("../deno.json", import.meta.url)),
  ) as { exports: Record<string, string> };
  assertEquals(config.exports["./kit"], "./kit.ts");
  assertEquals(config.exports["./screens"], "./screens.ts");
  assertEquals(config.exports["./testing"], "./testing.ts");
});

Deno.test("@toyart/engine/kit exports the kit surface", () => {
  for (
    const name of [
      "createKitPlugin",
      "kitPlugins",
      "KIT_DEFAULTS",
      "KIT_REPLICATED_COMPONENTS",
      "kitSimulatesHere",
      "FLAG_NAME_PATTERN",
      "applyDamage",
      "seek",
      "flee",
      "arrive",
      "wander",
      "findPath",
      "createNavMap",
      "spawnSchedule",
      "startDialogue",
      "createBuildMode",
      "spawnDecal",
      "Decal",
      "DECAL_LIMITS",
      "Health",
      "Interacted",
    ]
  ) {
    assert(name in kit, name);
  }
});

Deno.test("@toyart/engine/screens and /testing export their surface", () => {
  for (
    const name of [
      "installDefaultScreens",
      "MAIN_MENU_SCREEN",
      "PAUSE_SCREEN",
      "SETTINGS_SCREEN",
      "ROOM_BROWSER_SCREEN",
      "ACCOUNT_SCREEN",
    ]
  ) {
    assert(name in screens, name);
  }
  assertEquals(screens.PAUSE_SCREEN.name, "engine.menu.pause");
  assert("createTestWorld" in testing);
});
