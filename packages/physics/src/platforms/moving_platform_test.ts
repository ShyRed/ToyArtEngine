/**
 * Moving platforms on real Rapier (PHY-13, M02 exit criterion; contract §6.1): riders on spinning
 * discs keep their disc-relative position, Z-locked riders see a turntable, translating platforms
 * and lifts carry, tween-driven progress, momentum when leaving a carrier, and TAE6108.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, type Entity, quat, type Vec3, vec3 } from "@toyart/core";
import type { CharacterControllerData } from "../controllers/step_context.ts";
import { type PhysicsTestBlock, physicsTestCharacterScene } from "../testing/character_scene.ts";

const FLOOR: PhysicsTestBlock = { position: { x: 0, y: -0.5, z: 0 }, size: { x: 60, y: 1, z: 60 } };

/** A 6 × 0.4 × 6 disc-like platform (top y = 1) spinning about Y, optionally travelling. */
function disc(spinDegPerS: number, points: Vec3[] = []): PhysicsTestBlock {
  return {
    position: { x: 0, y: 0.8, z: 0 },
    size: { x: 6, y: 0.4, z: 6 },
    kind: "kinematicPosition",
    platformPath: {
      points,
      spinDegPerS: { x: 0, y: spinDegPerS, z: 0 },
      speed: 1,
      ease: "linear",
      pauseSeconds: 0,
    },
  };
}

/** The rider's position in the platform's frame: conj(q)·(p − c). */
function relative(rider: Entity, platform: Entity): Vec3 {
  const out = vec3.sub(vec3.create(), rider.transform!.position, platform.transform!.position);
  return vec3.applyQuat(out, out, quat.conjugate(quat.identity(), platform.transform!.rotation));
}

/** Max drift of the disc-relative position over 600 Ticks for a rider of `mode`. */
async function discDrift(
  mode: CharacterControllerData["movement"]["mode"],
  spin: number,
  points: Vec3[] = [],
): Promise<{ drift: number; lane: boolean }> {
  const scene = await physicsTestCharacterScene({
    perspective: "full3d",
    blocks: [FLOOR, disc(spin, points)],
    characters: [{ position: { x: 1.5, y: 1.51, z: 0.8 }, controller: { movement: { mode } } }],
  });
  const rider = scene.characters[0]!;
  const platform = scene.blocks[1]!;
  scene.step(5);
  const start = relative(rider, platform);
  let drift = 0;
  let lane = true;
  for (let i = 0; i < 600; i++) {
    scene.step(1);
    drift = Math.max(drift, vec3.distance(relative(rider, platform), start));
    lane &&= rider.transform!.position.z === 0.8;
  }
  // A Z-locked rider is not carried: it drifts toward the rim and falls off (turntable).
  if (mode !== "platformer") assertEquals(rider.characterState!.ground, platform.id);
  scene.dispose();
  return { drift, lane };
}

Deno.test("a thirdPerson and a topDown character on a disc spinning 45°/s in full3d keep their disc-relative position within 0.01 m over 600 Ticks", async () => {
  for (const mode of ["thirdPerson", "topDown"] as const) {
    const { drift } = await discDrift(mode, 45);
    assert(drift < 0.01, `${mode}: ${drift} m`);
  }
});

Deno.test("riders stay within 0.01 m at 90°/s and with spin plus travel", async () => {
  assert((await discDrift("thirdPerson", 90)).drift < 0.01);
  const travel = [{ x: 0, y: 0.8, z: 0 }, { x: 2, y: 0.8, z: 0 }];
  assert((await discDrift("topDown", 45, travel)).drift < 0.01);
  const bob = [{ x: 0, y: 0.8, z: 0 }, { x: 0, y: 1.8, z: 0 }];
  assert((await discDrift("thirdPerson", 45, bob)).drift < 0.01);
});

Deno.test("a Z-locked rider on a disc spinning about Y is not carried (turntable, documented)", async () => {
  const { drift, lane } = await discDrift("platformer", 45);
  assert(lane, "the rider keeps its lane");
  assert(drift > 1, `turntable: ${drift} m disc-relative drift`);
});

Deno.test("translating platforms and lifts carry their riders exactly", async () => {
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR, {
      position: { x: 0, y: 0.8, z: 0 },
      size: { x: 3, y: 0.4, z: 3 },
      kind: "kinematicPosition",
      platformPath: {
        points: [{ x: 0, y: 0.8, z: 0 }, { x: 4, y: 2.8, z: 0 }],
        speed: 2,
        pauseSeconds: 0.5,
      },
    }],
    characters: [{ position: { x: 0.5, y: 1.51, z: 0 } }],
  });
  const rider = scene.characters[0]!;
  const platform = scene.blocks[1]!;
  scene.step(3);
  const offset = rider.transform!.position.x - platform.transform!.position.x;
  for (let i = 0; i < 300; i++) {
    scene.step(1);
    assert(rider.characterState!.grounded, `Tick ${scene.tick - 1}`);
    assertAlmostEquals(rider.transform!.position.x - platform.transform!.position.x, offset, 2e-3);
    assertAlmostEquals(rider.transform!.position.y - platform.transform!.position.y, 0.71, 0.03);
  }
  scene.dispose();
});

Deno.test("tween-driven progress (speed 0) moves the platform and its rider together", async () => {
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR, {
      position: { x: 0, y: 0.8, z: 0 },
      size: { x: 3, y: 0.4, z: 3 },
      kind: "kinematicPosition",
      platformPath: { points: [{ x: 0, y: 0.8, z: 0 }, { x: 3, y: 0.8, z: 0 }], speed: 0 },
    }],
    characters: [{ position: { x: 0, y: 1.51, z: 0 } }],
  });
  const rider = scene.characters[0]!;
  const platform = scene.blocks[1]!;
  scene.step(3);
  for (let i = 1; i <= 60; i++) {
    // What a tween on platformPath.progress writes in postTick.
    platform.platformPath!.progress = i / 60;
    scene.step(1);
    assertAlmostEquals(rider.transform!.position.x, platform.transform!.position.x, 2e-3);
  }
  assertAlmostEquals(platform.transform!.position.x, 3, 1e-9);
  scene.dispose();
});

/** A platformer on a platform that moves with `velocity` (m/s, linear, long path). */
async function rideMovingPlatform(velocity: Vec3, inherit = true) {
  const end = vec3.addScaled(vec3.create(), { x: 0, y: 0.8, z: 0 }, velocity, 20);
  const scene = await physicsTestCharacterScene({
    blocks: [FLOOR, {
      position: { x: 0, y: 0.8, z: 0 },
      size: { x: 3, y: 0.4, z: 3 },
      kind: "kinematicPosition",
      platformPath: {
        points: [{ x: 0, y: 0.8, z: 0 }, end],
        speed: vec3.length(velocity),
        ease: "linear",
        mode: "once",
      },
    }],
    characters: [{
      position: { x: 0, y: 1.51, z: 0 },
      controller: { inheritPlatformVelocity: inherit },
    }],
  });
  scene.step(20);
  return { scene, rider: scene.characters[0]!, platform: scene.blocks[1]! };
}

Deno.test("jumping off a rising lift adds the lift's upward velocity", async () => {
  const launch = async (speed: number) => {
    const { scene, rider } = await rideMovingPlatform({ x: 0, y: speed, z: 0 });
    assertAlmostEquals(rider.characterState!.platformVelocity.y, speed, 0.01);
    rider.characterIntent!.jumpPressedTick = scene.tick;
    rider.characterIntent!.jump = true;
    scene.step(1);
    const vy = rider.characterState!.velocity.y;
    scene.dispose();
    return vy;
  };
  assertAlmostEquals(await launch(1.5) - await launch(0.0001), 1.5, 0.01);
});

Deno.test("walking off a sliding platform keeps its vx; inheritPlatformVelocity false adds nothing", async () => {
  for (const inherit of [true, false]) {
    const { scene, rider } = await rideMovingPlatform({ x: 2, y: 0, z: 0 }, inherit);
    assertAlmostEquals(rider.characterState!.platformVelocity.x, 2, 0.01);
    rider.characterIntent!.move.x = 1;
    scene.stepUntil(() => !rider.characterState!.grounded, 120);
    assertAlmostEquals(
      rider.characterState!.velocity.x,
      inherit ? 9 : 7,
      0.01,
      `inherit ${inherit}`,
    );
    scene.dispose();
  }
});

Deno.test("a platformPath on a non-kinematicPosition body logs TAE6108 and is ignored", async () => {
  const logs = captureLogs();
  try {
    const scene = await physicsTestCharacterScene({
      blocks: [FLOOR, {
        position: { x: 0, y: 3, z: 0 },
        size: { x: 1, y: 1, z: 1 },
        kind: "dynamic",
        platformPath: { points: [{ x: 0, y: 3, z: 0 }, { x: 5, y: 3, z: 0 }] },
      }],
    });
    scene.step(2);
    assert(logs.records.some((record) => record.code === "TAE6108"));
    assertEquals(scene.blocks[1]!.platformPath!.progress, 0);
    scene.dispose();
  } finally {
    logs.dispose();
  }
});
