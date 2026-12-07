/**
 * Jump Assist (A11Y-07; M18 contract §13.6): `physics.assists` multiplies the coyote time and the
 * jump buffer of Player-input Character Controllers only. With { coyoteTimeScale: 2,
 * jumpBufferScale: 1.5 } at 60 Hz the defaults (0.1 s, 0.12 s) become 12 and 10 Ticks instead of
 * 6 and 7.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { defineComponent, definePlugin, type Entity, field } from "@toyart/core";
import type { PhysicsAssists } from "../assists.ts";
import type { PhysicsWorldState } from "../physics_world.ts";
import { PhysicsTestCharacter } from "../testing/character_harness.ts";
import { physicsTestCharacterScene, type PhysicsTestScene } from "../testing/character_scene.ts";

const JUMP_ASSIST: PhysicsAssists = { coyoteTimeScale: 2, jumpBufferScale: 1.5 };

/** A platformer on a ledge (fake scene) walking toward the edge. */
function ledge(assists?: PhysicsAssists): PhysicsTestCharacter {
  const character = new PhysicsTestCharacter({
    groundY: -100,
    position: { x: -2, y: 1.5, z: 0 },
    assists,
  });
  character.addBox({ x: -20, y: 0, z: -2 }, { x: 0, y: 1, z: 2 });
  character.step(2);
  character.intent.move.x = 1;
  return character;
}

/** Presses jump `k` Ticks after the last grounded Tick; true when it jumped (kind coyote). */
function coyoteJumpAfter(k: number, assists?: PhysicsAssists): boolean {
  const character = ledge(assists);
  character.stepUntil(() => !character.state.grounded);
  const lastGrounded = character.state.lastGroundedTick;
  character.step(lastGrounded + k - character.tick);
  character.pressJump();
  character.step(1);
  return character.jumpKinds().includes("coyote");
}

/** Presses jump `early` Ticks before the landing Tick of a fall; true when the buffered jump fired. */
function bufferedJumpBefore(early: number, assists?: PhysicsAssists): boolean {
  const control = new PhysicsTestCharacter({ position: { x: 0, y: 3.5, z: 0 } });
  control.stepUntil(() => control.state.grounded);
  const landing = control.tick - 1;
  const character = new PhysicsTestCharacter({ position: { x: 0, y: 3.5, z: 0 }, assists });
  character.step(landing - early);
  character.pressJump();
  character.stepUntil(() => character.tick > landing + 1);
  return character.jumpKinds().includes("buffered");
}

Deno.test("Jump Assist doubles coyote time: 12 Ticks jump, 13 do not (6 / 7 without)", () => {
  assertEquals(coyoteJumpAfter(6), true);
  assertEquals(coyoteJumpAfter(7), false);
  assertEquals(coyoteJumpAfter(12, JUMP_ASSIST), true);
  assertEquals(coyoteJumpAfter(13, JUMP_ASSIST), false);
});

Deno.test("Jump Assist scales the jump buffer by 1.5: 10 Ticks fire, 11 do not (7 / 8 without)", () => {
  assertEquals(bufferedJumpBefore(7), true);
  assertEquals(bufferedJumpBefore(8), false);
  assertEquals(bufferedJumpBefore(10, JUMP_ASSIST), true);
  assertEquals(bufferedJumpBefore(11, JUMP_ASSIST), false);
});

/** A stand-in for the engine's `playerInput` Component (physics never imports the engine). */
const PlayerInputStandIn = defineComponent("playerInput", {
  doc: "Test stand-in for the engine's playerInput Component.",
  fields: { slot: field.integer({ default: 0, min: 0, max: 3 }) },
});
const standInPlugin = definePlugin({
  name: "playerInputStandIn",
  doc: "Registers a playerInput Component for the Jump Assist test.",
  components: [PlayerInputStandIn],
});

/** A Rapier ledge with one character (with or without `playerInput`) and Jump Assist on. */
async function rapierLedge(player: boolean): Promise<{ scene: PhysicsTestScene; entity: Entity }> {
  const scene = await physicsTestCharacterScene({
    plugins: [standInPlugin],
    blocks: [
      { position: { x: -10, y: 0.5, z: 0 }, size: { x: 20, y: 1, z: 4 } },
      { position: { x: 0, y: -10.5, z: 0 }, size: { x: 60, y: 1, z: 4 } },
    ],
    characters: [{
      position: { x: -2, y: 1.51, z: 0 },
      components: player ? { playerInput: {} } : {},
    }],
  });
  (scene.simulation.world.resource("physics") as PhysicsWorldState).assists = JUMP_ASSIST;
  const entity = scene.characters[0]!;
  scene.step(2);
  entity.characterIntent!.move.x = 1;
  return { scene, entity };
}

Deno.test("physics.assists widens only Player-input controllers (real Rapier, ledge)", async () => {
  for (const player of [true, false]) {
    const { scene, entity } = await rapierLedge(player);
    scene.stepUntil(() => !entity.characterState!.grounded, 120);
    const lastGrounded = entity.characterState!.lastGroundedTick;
    scene.step(lastGrounded + 10 - scene.tick); // beyond 6 Ticks, within 12
    entity.characterIntent!.jumpPressedTick = scene.tick;
    entity.characterIntent!.jump = true;
    scene.step(1);
    assertEquals(scene.jumps.get(entity.id) ?? [], player ? ["coyote"] : [], `player ${player}`);
    scene.dispose();
  }
});
