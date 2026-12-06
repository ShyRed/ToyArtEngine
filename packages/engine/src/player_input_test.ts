/**
 * `playerInput` version 2 (M20 §9.1): `slot` defaults to 0, and a Prefab saved with version 1
 * (`fixtures/player_input_v1.prefab.json`) loads as version 2 with no dropped leaf and drives slot 0.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { createData, migrateComponentData, type ValidationProblem } from "@toyart/core";
import { prefabFormat, spawnEntityDocuments } from "@toyart/world";
import { createGame } from "./create_game.ts";
import { PlayerInput } from "./player_input.ts";

const fixture = JSON.parse(
  await Deno.readTextFile(new URL("./fixtures/player_input_v1.prefab.json", import.meta.url)),
);

Deno.test("playerInput is version 2 with slot 0 by default", () => {
  assertEquals(PlayerInput.version, 2);
  assertEquals(createData(PlayerInput.fields), { slot: 0 });
});

Deno.test("a version 1 value migrates without a dropped leaf in both modes", () => {
  for (const mode of ["full", "patch"] as const) {
    const problems: ValidationProblem[] = [];
    const migrated = migrateComponentData(PlayerInput, {}, 1, mode, problems, "", {
      checkLeaves: true,
    });
    assertEquals(problems, []);
    assertEquals(migrated, {});
  }
});

Deno.test("the v1 Prefab fixture's entries spawn as playerInput 2 driving slot 0", () => {
  assertEquals(fixture.componentVersions.playerInput, 1);
  const game = createGame({ headless: true });
  // A valid Prefab (TAE7405 otherwise); spawned standalone, its "root" entry needs a Stable ID.
  loadDocument(prefabFormat, structuredClone(fixture), { registry: game.world.registry });
  const entries = [{ ...fixture.entities[0], id: "player-character" }];
  const [root] = spawnEntityDocuments(game.world, entries, {
    purpose: "authored",
    componentVersions: fixture.componentVersions,
  });
  assertEquals(game.world.get(root!)?.playerInput, { slot: 0 });
});
