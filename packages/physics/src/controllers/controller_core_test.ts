/**
 * KCC core on real Rapier (PHY-09, M02 exit criteria; contract §5.3, §5.5 "No stalls"): slopes,
 * steps, no stalled Ticks, the ground cast, snap down ramps, wall slide, pushing a toy block and
 * TAE6201.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, type Entity, type Vec3 } from "@toyart/core";
import { type PhysicsTestBlock, physicsTestCharacterScene } from "../testing/character_scene.ts";

/** The floor: top at y = 0, from x = -20 to 60. */
const FLOOR: PhysicsTestBlock = {
  position: { x: 20, y: -0.5, z: 0 },
  size: { x: 80, y: 1, z: 8 },
  name: "floor",
};

/**
 * A ramp rising toward +X at `angleDeg` whose top surface starts at (x0, 0) and rises `height`
 * meters, plus a plateau at that height beyond it.
 */
function ramp(x0: number, angleDeg: number, height: number): PhysicsTestBlock[] {
  const angle = angleDeg * Math.PI / 180;
  const length = height / Math.sin(angle);
  const thickness = 0.5;
  // Local top-left corner (-length/2, thickness/2) sits at (x0, 0).
  const cornerX = -length / 2 * Math.cos(angle) - thickness / 2 * Math.sin(angle);
  const cornerY = -length / 2 * Math.sin(angle) + thickness / 2 * Math.cos(angle);
  const topX = x0 + height / Math.tan(angle);
  return [
    {
      position: { x: x0 - cornerX, y: -cornerY, z: 0 },
      size: { x: length, y: thickness, z: 8 },
      rotationDeg: { x: 0, y: 0, z: angleDeg },
    },
    {
      position: { x: topX + 10, y: height / 2, z: 0 },
      size: { x: 20, y: height, z: 8 },
    },
  ];
}

/** A platformer at `x` on the floor with ground.maxSpeed `speed`, walking +X. */
async function walker(speed: number, blocks: PhysicsTestBlock[], x = 0, y = 0.51) {
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR, ...blocks],
    characters: [{
      position: { x, y, z: 0 },
      controller: { movement: { mode: "platformer", ground: { maxSpeed: speed } } },
    }],
  });
  const player = scene.characters[0]!;
  scene.step(2);
  player.characterIntent!.move.x = 1;
  return { scene, player, position: player.transform!.position as Vec3 };
}

const feet = (player: Entity) => player.transform!.position.y - 0.5;

Deno.test("walking into a 50° ramp for 3 s gains < 0.1 m height", async () => {
  const { scene, player } = await walker(7, ramp(2, 50, 3));
  let highest = feet(player);
  for (let i = 0; i < 180; i++) {
    scene.step(1);
    highest = Math.max(highest, feet(player));
  }
  assert(highest < 0.1, `${highest}`);
  scene.dispose();
});

Deno.test("a 45° ramp is climbed to its top at 1, 2 and 7 m/s", async () => {
  for (const speed of [1, 2, 7]) {
    const { scene, player, position } = await walker(speed, ramp(1, 45, 2));
    scene.stepUntil(() => position.x > 3.5, Math.ceil(60 * 12 / speed) + 120);
    assertAlmostEquals(feet(player), 2, 0.03, `${speed} m/s`);
    scene.dispose();
  }
});

Deno.test("a 0.3 m step is walked up at 1, 2 and 7 m/s; a 0.4 m step blocks", async () => {
  for (const speed of [1, 2, 7]) {
    const step: PhysicsTestBlock = {
      position: { x: 11, y: 0.15, z: 0 },
      size: { x: 20, y: 0.3, z: 8 },
    };
    const { scene, player, position } = await walker(speed, [step]);
    scene.stepUntil(() => position.x > 2, Math.ceil(60 * 3 / speed) + 60);
    assertAlmostEquals(feet(player), 0.3, 0.03, `${speed} m/s`);
    scene.dispose();
  }
  const wall: PhysicsTestBlock = {
    position: { x: 11, y: 0.2, z: 0 },
    size: { x: 20, y: 0.4, z: 8 },
  };
  const { scene, player, position } = await walker(7, [wall]);
  scene.step(120);
  assert(position.x < 1, `${position.x}`);
  assert(feet(player) < 0.05);
  scene.dispose();
});

Deno.test("no stalled Tick on flat ground at 1, 2 and 7 m/s", async () => {
  for (const speed of [1, 2, 7]) {
    const { scene, player, position } = await walker(speed, [], -15);
    scene.stepUntil(() => player.characterState!.velocity.x >= speed, 30);
    const start = position.x;
    let previous = start;
    for (let i = 0; i < 240; i++) {
      scene.step(1);
      assert(position.x > previous, `${speed} m/s: stalled in Tick ${scene.tick - 1}`);
      previous = position.x;
      assert(player.characterState!.grounded, `${speed} m/s: airborne in Tick ${scene.tick - 1}`);
      assert(position.y >= 0.5 - 1e-3, `${speed} m/s: sank to ${position.y}`);
    }
    const expected = speed * 4;
    assertAlmostEquals(position.x - start, expected, expected * 0.01, `${speed} m/s`);
    scene.dispose();
  }
});

Deno.test("the ground Entity is found every Tick, by the downward cast when Rapier reports no ground collision", async () => {
  const { scene, player } = await walker(2, [], -15);
  const floor = scene.blocks[0]!.id;
  scene.moves.length = 0;
  scene.step(120);
  const own = scene.moves.filter((move) => move.entity === player.id);
  assertEquals(own.length, 120);
  for (const move of own) assertEquals(move.ground, floor, `Tick ${move.tick}`);
  assertEquals(player.characterState!.ground, floor);
  scene.dispose();
});

Deno.test("snapping keeps contact down 22.5° and 45° ramps at 7 m/s (no airborne Tick)", async () => {
  for (const angle of [22.5, 45]) {
    // A plateau 2 m high ending at x = 0, a ramp down toward +X, then the floor.
    const angleRad = angle * Math.PI / 180;
    const run = 2 / Math.tan(angleRad);
    const blocks = ramp(0, angle, 2).map((block) => ({
      ...block,
      position: { x: -block.position.x + run, y: block.position.y, z: 0 },
      rotationDeg: block.rotationDeg === undefined ? undefined : { x: 0, y: 0, z: -angle },
    }));
    const { scene, player, position } = await walker(7, blocks, -3, 2.51);
    for (let i = 0; i < 120; i++) {
      scene.step(1);
      assert(player.characterState!.grounded, `${angle}°: airborne at x = ${position.x}`);
    }
    assert(position.x > run + 3, `${angle}°: ${position.x}`);
    assertAlmostEquals(feet(player), 0, 0.03);
    scene.dispose();
  }
});

Deno.test("a platformer falling against a wall slides at wall.slideSpeed", async () => {
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR, { position: { x: 1.5, y: 5, z: 0 }, size: { x: 1, y: 10, z: 8 } }],
    characters: [{ position: { x: 0.7, y: 8, z: 0 } }],
  });
  const player = scene.characters[0]!;
  player.characterIntent!.move.x = 1;
  scene.step(60);
  assertEquals(player.characterState!.mode, "wallSlide");
  assertEquals(player.characterState!.wallSide, 1);
  assertEquals(player.characterState!.velocity.y, -2.5);
  scene.dispose();
});

Deno.test("a character pushes a 1 kg toy block and keeps walking", async () => {
  const block: PhysicsTestBlock = {
    position: { x: 2, y: 0.5, z: 0 },
    size: { x: 1, y: 1, z: 1 },
    kind: "dynamic",
  };
  const { scene, position } = await walker(2, [block]);
  const toy = scene.blocks[1]!.transform!.position;
  scene.step(120);
  assert(toy.x > 2.5, `block at ${toy.x}`);
  assert(position.x > 1.5, `character at ${position.x}`);
  scene.dispose();
});

Deno.test("height < 2 × radius logs TAE6201 and builds nothing", async () => {
  const logs = captureLogs();
  try {
    const scene = await physicsTestCharacterScene({
      blocks: [FLOOR],
      characters: [{ position: { x: 0, y: 1, z: 0 }, controller: { height: 0.5, radius: 0.3 } }],
    });
    assert(logs.records.some((record) => record.code === "TAE6201"));
    scene.step(10);
    assertEquals(scene.characters[0]!.transform!.position.y, 1);
    scene.dispose();
  } finally {
    logs.dispose();
  }
});
