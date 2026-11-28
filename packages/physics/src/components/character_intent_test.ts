/**
 * Invariant P7 through the whole physics Plugin (M02 contract §1, §15.2): physics never writes
 * `characterIntent`. The intent object is frozen during `step` (strict-mode writes would throw)
 * while the character runs, jumps and lands, on the fake backend and on real Rapier.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { PhysicsBackendFactory } from "../backend/physics_backend.ts";
import { createRapierBackend } from "../backend/rapier_backend.ts";
import { createFakeBackend } from "../testing/fake_backend.ts";
import { physicsTestSimulation } from "../testing/physics_test_plugin.ts";

async function runFrozen(createBackend: PhysicsBackendFactory) {
  const simulation = await physicsTestSimulation({ createBackend, load: true });
  const world = simulation.world;
  world.spawn({
    transform: { position: { x: 0, y: -0.5, z: 0 } },
    collider: { shape: { kind: "box", size: { x: 40, y: 1, z: 4 } } },
  });
  const player = world.spawn({
    transform: { position: { x: 0, y: 0.51, z: 0 } },
    characterController: {},
  });
  world.resource("physics").settle();
  const intent = world.get(player.id)!.characterIntent!;
  intent.move.x = 1;
  intent.jump = true;
  intent.jumpPressedTick = simulation.time.tick + 10;
  intent.dashPressedTick = simulation.time.tick + 20;
  Object.freeze(intent.move);
  Object.freeze(intent);
  const jumps = world.events.reader("characterJumped");
  simulation.step(120);
  const kinds = jumps.read().map((event) => event.kind);
  jumps.dispose();
  const transform = world.get(player.id)!.transform!;
  const state = world.get(player.id)!.characterState!;
  simulation.dispose();
  return { kinds, x: transform.position.x, state, intent };
}

Deno.test("physics never writes characterIntent: a frozen intent steps without throwing (fake backend)", async () => {
  const { kinds, x, intent } = await runFrozen(createFakeBackend);
  assertEquals(kinds, ["ground"]);
  assert(x > 5, `moved to ${x}`);
  assertEquals(intent.jumpPressedTick, 10);
});

Deno.test("physics never writes characterIntent: a frozen intent steps without throwing (Rapier)", async () => {
  const { kinds, x, state } = await runFrozen(createRapierBackend);
  assertEquals(kinds, ["ground"]);
  assert(x > 5, `moved to ${x}`);
  assertEquals(state.jumpConsumedTick, 10);
});
