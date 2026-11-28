/**
 * The per-Tick state machine (M02 contract §5.5) on the fake scene: re-step idempotence and
 * intent never written (invariant P7), jump latency, landing events, drop-through, one-way
 * platforms and platform momentum.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { DeepPartial } from "@toyart/core";
import { PhysicsTestCharacter } from "../testing/character_harness.ts";
import type { CharacterControllerData } from "./step_context.ts";

/** Runs one Tick of `source`'s character from deep copies of its data with a fresh runtime. */
function stepCopy(source: PhysicsTestCharacter, options: { fresh: boolean }) {
  const copy = new PhysicsTestCharacter({
    controller: structuredClone(source.controller) as DeepPartial<CharacterControllerData>,
    position: source.position,
    groundY: source.scene.groundY,
  });
  for (let i = 0; i < source.scene.boxCount; i++) {
    const box = source.scene.boxes[i]!;
    copy.addBox(box.min, box.max, { oneWay: box.oneWay, driven: box.driven });
  }
  Object.assign(copy.intent, structuredClone(source.intent));
  Object.assign(copy.state, structuredClone(source.state));
  copy.tick = source.tick;
  if (!options.fresh) {
    // Reuse the source's runtime caches: they must not change the result.
    Object.defineProperty(copy, "runtime", { value: source.runtime });
  }
  copy.step(1);
  return { state: copy.state, position: copy.position, events: copy.events };
}

Deno.test("re-stepping a Tick from copied data is idempotent (bit-identical, P7)", () => {
  const character = new PhysicsTestCharacter({
    controller: { movement: { mode: "platformer", jump: { airJumps: 1 } } },
  });
  character.addBox({ x: 3, y: 0, z: -2 }, { x: 5, y: 1.2, z: 2 });
  character.intent.move.x = 1;
  const script = (tick: number) => {
    if (tick === 4 || tick === 20 || tick === 50) character.pressJump();
    if (tick === 12) character.intent.jump = false;
    if (tick === 60) character.intent.move.x = -0.5;
  };
  for (let tick = 0; tick < 120; tick++) {
    script(tick);
    const first = stepCopy(character, { fresh: true });
    const second = stepCopy(character, { fresh: false });
    assertEquals(second, first, `Tick ${tick}`);
    character.step(1);
    assertEquals(character.state, first.state, `Tick ${tick}`);
    assertEquals(character.position, first.position, `Tick ${tick}`);
  }
  assert(character.jumpKinds().length >= 2);
});

Deno.test("physics never writes characterIntent: a frozen intent steps without throwing", () => {
  const character = new PhysicsTestCharacter();
  character.intent.move.x = 1;
  character.intent.jump = true;
  character.intent.jumpPressedTick = 3;
  character.intent.dashPressedTick = 5;
  Object.freeze(character.intent.move);
  Object.freeze(character.intent);
  character.step(120);
  assertEquals(character.jumpKinds(), ["ground"]);
  assertEquals(character.intent.jumpPressedTick, 3);
});

Deno.test("a press while grounded leaves the ground in the same Tick", () => {
  const character = new PhysicsTestCharacter();
  character.step(3);
  const feet = character.feetY;
  character.pressJump();
  character.step(1);
  assert(character.feetY > feet);
  assertEquals(character.state.grounded, false);
  assertEquals(character.state.mode, "airborne");
  assertEquals(character.state.jumpedTick, 3);
  assertEquals(character.state.jumpConsumedTick, 3);
});

Deno.test("each press is used once and a future stamp waits for its Tick", () => {
  const character = new PhysicsTestCharacter();
  character.step(2);
  character.intent.jumpPressedTick = 10;
  character.intent.jump = true;
  character.step(5);
  assertEquals(character.jumpKinds(), []);
  character.stepUntil(() => character.jumpKinds().length === 1);
  assertEquals(character.state.jumpedTick, 10);
  character.stepUntil(() => character.state.grounded);
  character.step(30);
  assertEquals(character.jumpKinds(), ["ground"]);
});

Deno.test("landing emits characterLanded with the downward speed; a spawned character does not", () => {
  const character = new PhysicsTestCharacter({ position: { x: 0, y: 3, z: 0 } });
  const ground = character.addBox({ x: -5, y: -1, z: -5 }, { x: 5, y: 0, z: 5 });
  let speed = 0;
  character.stepUntil(() => {
    if (!character.state.grounded) speed = -character.state.velocity.y;
    return character.state.grounded;
  });
  const landed = character.events.filter((event) => event.name === "characterLanded");
  assertEquals(landed.length, 1);
  assertEquals(landed[0]!.payload.ground, ground);
  assert(landed[0]!.payload.speed >= speed);
  assertEquals(character.state.landedTick, character.tick - 1);
  assertEquals(character.state.groundY, 0);

  const standing = new PhysicsTestCharacter();
  standing.step(10);
  assertEquals(standing.events, []);
  assert(standing.state.grounded);
});

Deno.test("down + jump on a one-way platform drops through; jump alone jumps", () => {
  const setup = () => {
    const character = new PhysicsTestCharacter({ position: { x: 0, y: 2.5, z: 0 } });
    character.addBox({ x: -3, y: 1.8, z: -2 }, { x: 3, y: 2, z: 2 }, { oneWay: true });
    character.step(3);
    assert(character.state.grounded);
    assertAlmostEquals(character.feetY, 2, 1e-9);
    return character;
  };
  const dropper = setup();
  dropper.intent.move.y = -1;
  dropper.pressJump();
  dropper.step(1);
  assertEquals(dropper.jumpKinds(), []);
  assertEquals(dropper.state.dropThroughEndTick, 3 + 15);
  dropper.stepUntil(() => dropper.state.grounded);
  assertAlmostEquals(dropper.feetY, 0, 1e-9);

  const jumper = setup();
  jumper.pressJump();
  jumper.step(1);
  assertEquals(jumper.jumpKinds(), ["ground"]);
});

Deno.test("a character jumps up through a one-way platform and lands on it", () => {
  const character = new PhysicsTestCharacter();
  character.addBox({ x: -3, y: 1.3, z: -2 }, { x: 3, y: 1.5, z: 2 }, { oneWay: true });
  character.step(2);
  character.pressJump();
  character.step(1);
  character.stepUntil(() => character.state.grounded);
  assertAlmostEquals(character.feetY, 1.5, 1e-9);
});

Deno.test("solid ceilings stop the rise and zero the upward speed", () => {
  const character = new PhysicsTestCharacter();
  character.addBox({ x: -3, y: 2, z: -2 }, { x: 3, y: 3, z: 2 });
  character.step(2);
  character.pressJump();
  character.stepUntil(() => character.position.y + 0.5 >= 2 - 1e-9);
  assertEquals(character.state.velocity.y <= 0, true);
});

Deno.test("walking off a moving platform keeps its velocity; inheritPlatformVelocity false adds nothing", () => {
  for (const inherit of [true, false]) {
    const character = new PhysicsTestCharacter({
      groundY: -100,
      position: { x: 0, y: 1.5, z: 0 },
      controller: { inheritPlatformVelocity: inherit },
    });
    const platform = character.addBox({ x: -1, y: 0, z: -1 }, { x: 1, y: 1, z: 1 }, {
      driven: true,
    });
    character.step(2);
    character.movePlatform(platform, { x: 2 / 60, y: 0, z: 0 });
    character.step(30);
    assertEquals(character.state.ground, platform);
    assertAlmostEquals(character.state.platformVelocity.x, 2, 1e-9);
    assertAlmostEquals(character.position.x, 30 * 2 / 60, 1e-9);
    character.intent.move.x = 1;
    character.stepUntil(() => !character.state.grounded);
    const own = Math.min(7, 70 * (character.tick - 32) / 60);
    assertAlmostEquals(character.state.velocity.x, own + (inherit ? 2 : 0), 0.6);
    assert(inherit ? character.state.velocity.x > 7 : character.state.velocity.x <= 7);
  }
});

Deno.test("jumping off a rising lift adds the lift's upward speed", () => {
  const apexFrom = (liftSpeed: number) => {
    const character = new PhysicsTestCharacter({ position: { x: 0, y: 1.5, z: 0 } });
    const lift = character.addBox({ x: -1, y: 0, z: -1 }, { x: 1, y: 1, z: 1 }, { driven: true });
    character.step(2);
    character.movePlatform(lift, { x: 0, y: liftSpeed / 60, z: 0 });
    character.step(10);
    assertEquals(character.state.ground, lift);
    assertAlmostEquals(character.state.platformVelocity.y, liftSpeed, 1e-9);
    character.pressJump();
    character.step(1);
    return character.state.velocity.y;
  };
  assertAlmostEquals(apexFrom(1.5) - apexFrom(0), 1.5, 1e-9);
});
