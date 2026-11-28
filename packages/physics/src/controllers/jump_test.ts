/**
 * Jump feel (PHY-10, M02 exit criteria; contract §5.4, §5.5 "Timing guarantees"): coyote time,
 * the landing-Tick buffer, variable height, the held apex, apex hang, air jumps and the fall cap.
 *
 * The exit criteria (coyote, buffer, tap) run on real Rapier through the whole physics Plugin
 * (`character_scene.ts`, a ledge and a fall); every rule also runs directly on the state machine
 * against the fake scene (`character_harness.ts`).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { Entity } from "@toyart/core";
import { PhysicsTestCharacter } from "../testing/character_harness.ts";
import { physicsTestCharacterScene, type PhysicsTestScene } from "../testing/character_scene.ts";

/** A platformer on a 20 m ledge (top y = 1, edge at x = 0) walking toward the edge. */
function ledge(): PhysicsTestCharacter {
  const character = new PhysicsTestCharacter({
    groundY: -100,
    position: { x: -2, y: 1.5, z: 0 },
  });
  character.addBox({ x: -20, y: 0, z: -2 }, { x: 0, y: 1, z: 2 });
  character.step(2);
  assert(character.state.grounded);
  character.intent.move.x = 1;
  return character;
}

/** Walks off the ledge; returns G, the last grounded Tick (the next Tick to run is G + 2). */
function walkOff(character: PhysicsTestCharacter): number {
  character.stepUntil(() => !character.state.grounded);
  return character.state.lastGroundedTick;
}

Deno.test("a press 6 Ticks (100 ms) after the last grounded Tick jumps with kind coyote; 7 Ticks does not", () => {
  for (const [k, jumps] of [[6, true], [7, false]] as const) {
    const character = ledge();
    const lastGrounded = walkOff(character);
    character.step(lastGrounded + k - character.tick);
    assertEquals(character.tick, lastGrounded + k);
    character.pressJump();
    character.step(1);
    assertEquals(character.state.velocity.y > 0, jumps, `G + ${k}`);
    assertEquals(character.jumpKinds(), jumps ? ["coyote"] : [], `G + ${k}`);
  }
});

Deno.test("no second coyote jump after a jump (lastGroundedTick = -1)", () => {
  const character = ledge();
  character.pressJump();
  character.step(1);
  assertEquals(character.state.lastGroundedTick, -1);
  character.intent.jump = false;
  character.step(2);
  character.pressJump();
  character.step(1);
  assertEquals(character.jumpKinds(), ["ground"]);
});

/** A platformer falling from 3 m onto the ground; L = the first Tick whose move ends grounded. */
function fall(): PhysicsTestCharacter {
  return new PhysicsTestCharacter({ position: { x: 0, y: 3.5, z: 0 } });
}

Deno.test("a press in Tick L − 7 fires in the landing Tick L with kind buffered; L − 8 does not fire", () => {
  const control = fall();
  control.stepUntil(() => control.state.grounded);
  const landing = control.tick - 1;
  assertEquals(control.state.landedTick, landing);

  for (const [early, fires] of [[7, true], [8, false]] as const) {
    const character = fall();
    character.step(landing - early);
    character.pressJump();
    character.step(1);
    assertEquals(character.jumpKinds(), [], "nothing fires in the air");
    while (character.tick <= landing) {
      character.step(1);
      // A fired buffered jump never leaves a grounded Tick without upward velocity.
      if (character.state.grounded) assertEquals(character.state.velocity.y, 0);
      else if (character.tick > landing) assert(character.state.velocity.y > 0);
    }
    assertEquals(character.state.landedTick, landing, `L − ${early}`);
    assertEquals(character.jumpKinds(), fires ? ["buffered"] : [], `L − ${early}`);
    assertEquals(character.state.grounded, !fires, `L − ${early}`);
    assertEquals(character.state.jumpedTick, fires ? landing : -1);
  }
});

Deno.test("a buffered landing jump rises from the landing point like a ground jump", () => {
  const control = fall();
  control.stepUntil(() => control.state.grounded);
  const buffered = fall();
  buffered.step(control.tick - 1 - 3);
  buffered.pressJump();
  buffered.stepUntil(() => buffered.jumpKinds().length > 0);
  const landingFeet = buffered.feetY;
  assertAlmostEquals(landingFeet, 0, 1e-9);
  let apex = 0;
  buffered.stepUntil(() => {
    apex = Math.max(apex, buffered.feetY);
    return buffered.state.velocity.y < 0;
  });
  assertAlmostEquals(apex, 2, 0.03);
});

/** Feet apex of one jump from standing (tap: jump held only in the press Tick). */
function apexOf(options: { tap?: boolean; tickRate?: number; apexGravity?: number } = {}): number {
  const character = new PhysicsTestCharacter({
    tickRate: options.tickRate,
    controller: options.apexGravity === undefined
      ? {}
      : { movement: { mode: "platformer", jump: { apexGravityMultiplier: options.apexGravity } } },
  });
  character.step(2);
  character.pressJump();
  character.step(1);
  if (options.tap === true) character.intent.jump = false;
  let apex = character.feetY;
  character.stepUntil(() => {
    apex = Math.max(apex, character.feetY);
    return character.state.grounded;
  });
  return apex;
}

Deno.test("a held jump peaks within 1 cm of jump.height without apex hang, at 60 and 30 Hz", () => {
  assertAlmostEquals(apexOf({ apexGravity: 1 }), 2, 0.01);
  assertAlmostEquals(apexOf({ apexGravity: 1, tickRate: 30 }), 2, 0.01);
});

Deno.test("with the defaults the held apex is in [height, height + 0.03] (60 Hz), within 1 cm at 30 Hz", () => {
  const apex = apexOf();
  assert(apex >= 2 && apex <= 2.03, `${apex}`);
  // At 30 Hz the hang covers fewer, coarser Ticks around the apex.
  assertAlmostEquals(apexOf({ tickRate: 30 }), 2, 0.01);
});

Deno.test("a one-Tick tap reaches between 20 % and 60 % of a held jump's apex", () => {
  const ratio = apexOf({ tap: true }) / apexOf();
  assert(ratio >= 0.2 && ratio <= 0.6, `${ratio}`);
  assertAlmostEquals(ratio, 0.305, 0.01);
});

Deno.test("the apex hang lasts 80–120 ms of a held jump", () => {
  const character = new PhysicsTestCharacter();
  character.step(2);
  character.pressJump();
  let hangTicks = 0;
  for (let i = 0; i < 60; i++) {
    const vy = character.state.velocity.y;
    if (character.state.jumping && i > 0 && Math.abs(vy) < 0.8) hangTicks += 1;
    character.step(1);
  }
  const ms = hangTicks * 1000 / 60;
  assert(ms >= 80 && ms <= 120, `${ms} ms`);
});

Deno.test("air jumps: one per airJumps, refilled on landing, with airJumpHeight", () => {
  const character = new PhysicsTestCharacter({
    controller: { movement: { mode: "platformer", jump: { airJumps: 1 } } },
  });
  character.step(2);
  character.pressJump();
  character.step(20);
  character.pressJump();
  character.step(1);
  character.step(5);
  character.pressJump();
  character.step(1);
  assertEquals(character.jumpKinds(), ["ground", "air"]);
  assertEquals(character.state.airJumpsUsed, 1);
  character.stepUntil(() => character.state.grounded);
  assertEquals(character.state.airJumpsUsed, 0);
});

Deno.test("an air jump needs a fresh press: a buffered press does not air-jump", () => {
  const character = new PhysicsTestCharacter({
    position: { x: 0, y: 10, z: 0 },
    controller: { movement: { mode: "platformer", jump: { airJumps: 1 } } },
  });
  character.pressJump();
  character.step(3);
  assertEquals(character.jumpKinds(), ["air"]);
  // A stamp from an earlier Tick (a buffered press) is not an air jump.
  const other = new PhysicsTestCharacter({
    position: { x: 0, y: 10, z: 0 },
    controller: { movement: { mode: "platformer", jump: { airJumps: 1 } } },
  });
  other.step(2);
  other.intent.jumpPressedTick = other.tick - 1;
  other.intent.jump = true;
  other.step(3);
  assertEquals(other.jumpKinds(), []);
});

Deno.test("falls never exceed air.maxFallSpeed", () => {
  const character = new PhysicsTestCharacter({ position: { x: 0, y: 60, z: 0 } });
  let fastest = 0;
  character.stepUntil(() => {
    fastest = Math.min(fastest, character.state.velocity.y);
    return character.state.grounded;
  });
  assertEquals(fastest, -18);
});

Deno.test("jump disabled: presses never jump", () => {
  const character = new PhysicsTestCharacter({
    controller: { movement: { mode: "platformer", jump: { enabled: false } } },
  });
  character.step(2);
  character.pressJump();
  character.step(5);
  assertEquals(character.jumpKinds(), []);
  assert(character.state.grounded);
});

// ---------------------------------------------------------------------------------------------
// Exit criteria on real Rapier

/** A Rapier ledge Level: a 20 m block (top y = 1, edge at x = 0) above a floor at y = -10. */
async function rapierLedge(): Promise<{ scene: PhysicsTestScene; player: Entity }> {
  const scene = await physicsTestCharacterScene({
    blocks: [
      { position: { x: -10, y: 0.5, z: 0 }, size: { x: 20, y: 1, z: 4 } },
      { position: { x: 0, y: -10.5, z: 0 }, size: { x: 60, y: 1, z: 4 } },
    ],
    characters: [{ position: { x: -2, y: 1.51, z: 0 } }],
  });
  const player = scene.characters[0]!;
  scene.step(2);
  player.characterIntent!.move.x = 1;
  return { scene, player };
}

function press(scene: PhysicsTestScene, player: Entity, hold = true): void {
  player.characterIntent!.jumpPressedTick = scene.tick;
  player.characterIntent!.jump = hold;
}

Deno.test("a press 6 Ticks (100 ms) after the last grounded Tick jumps with kind coyote; 7 Ticks does not (real Rapier, ledge Level)", async () => {
  for (const [k, jumps] of [[6, true], [7, false]] as const) {
    const { scene, player } = await rapierLedge();
    scene.stepUntil(() => !player.characterState!.grounded, 120);
    const lastGrounded = player.characterState!.lastGroundedTick;
    scene.step(lastGrounded + k - scene.tick);
    press(scene, player);
    scene.step(1);
    assertEquals(player.characterState!.velocity.y > 0, jumps, `G + ${k}`);
    assertEquals(scene.jumps.get(player.id) ?? [], jumps ? ["coyote"] : [], `G + ${k}`);
    scene.dispose();
  }
});

/** A Rapier fall from 3 m onto a floor. */
async function rapierFall(): Promise<{ scene: PhysicsTestScene; player: Entity }> {
  const scene = await physicsTestCharacterScene({
    blocks: [{ position: { x: 0, y: -0.5, z: 0 }, size: { x: 20, y: 1, z: 4 } }],
    characters: [{ position: { x: 0, y: 3.5, z: 0 } }],
  });
  return { scene, player: scene.characters[0]! };
}

Deno.test("a press in Tick L − 7 fires in the landing Tick L with kind buffered; a press in L − 8 does not fire (real Rapier)", async () => {
  const control = await rapierFall();
  control.scene.stepUntil(() => control.player.characterState!.grounded, 120);
  const landing = control.player.characterState!.landedTick;
  assertEquals(landing, control.scene.tick - 1);
  control.scene.dispose();

  for (const [early, fires] of [[7, true], [8, false]] as const) {
    const { scene, player } = await rapierFall();
    scene.step(landing - early - scene.tick);
    press(scene, player);
    while (scene.tick <= landing) {
      scene.step(1);
      // A fired buffered jump never leaves a grounded Tick without upward velocity.
      if (player.characterState!.grounded) assertEquals(player.characterState!.velocity.y, 0);
    }
    assertEquals(player.characterState!.landedTick, landing, `L − ${early}`);
    assertEquals(scene.jumps.get(player.id) ?? [], fires ? ["buffered"] : [], `L − ${early}`);
    if (fires) {
      assertEquals(player.characterState!.jumpedTick, landing);
      assertEquals(player.characterState!.grounded, false);
      assert(player.characterState!.velocity.y > 0);
    } else {
      assert(player.characterState!.grounded);
    }
    scene.dispose();
  }
});

Deno.test("a one-Tick tap reaches between 20 % and 60 % of a held jump's apex (real Rapier)", async () => {
  const apex = async (tap: boolean) => {
    const { scene, player } = await rapierFall();
    scene.stepUntil(() => player.characterState!.grounded, 120);
    scene.step(2);
    const base = player.transform!.position.y;
    press(scene, player);
    scene.step(1);
    if (tap) player.characterIntent!.jump = false;
    let highest = 0;
    scene.stepUntil(() => {
      highest = Math.max(highest, player.transform!.position.y - base);
      return player.characterState!.grounded;
    }, 120);
    scene.dispose();
    return highest;
  };
  const held = await apex(false);
  assert(held >= 2 && held <= 2.03, `held apex ${held}`);
  const ratio = await apex(true) / held;
  assert(ratio >= 0.2 && ratio <= 0.6, `${ratio}`);
});
