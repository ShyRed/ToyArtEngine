/**
 * physics.debugDraw (PHY-20; M02 contract §6.6): draws only while debugDraw.enabled and
 * physics.debugView; primitives from slot data with their segment counts and colors; Rapier's
 * debugRender only for hulls, trimeshes and heightfields; character ground rays; contact crosses
 * and their 256 per Tick cap; capacity.
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, type DeepPartial, type Simulation, type SpawnData } from "@toyart/core";
import { physicsTestRapierSimulation } from "../testing/physics_test_plugin.ts";
import { MAX_DEBUG_CONTACTS, PHYSICS_DEBUG_COLORS } from "./debug_system.ts";

/** Segments of the last Tick, counted per color. */
function segmentsByColor(simulation: Simulation): Map<string, number> {
  const buffer = simulation.world.resource("debugDraw").buffers.tick;
  const counts = new Map<string, number>();
  for (let i = 0; i < buffer.segmentCount; i++) {
    const color = buffer.segmentColors[i] ?? "";
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  return counts;
}

/** One Tick with only `data` in the World and the view on; segment counts per color. */
async function drawOnly(data: DeepPartial<SpawnData>): Promise<Map<string, number>> {
  const simulation = await physicsTestRapierSimulation({ simulation: { debugDraw: true } });
  simulation.world.spawn({ transform: {}, ...data } as SpawnData);
  simulation.world.resource("physics").debugView = true;
  simulation.step(1);
  const counts = segmentsByColor(simulation);
  simulation.dispose();
  return counts;
}

Deno.test("nothing is drawn unless debugDraw.enabled and physics.debugView are both on", async () => {
  for (const [enabled, view] of [[false, true], [true, false]]) {
    const simulation = await physicsTestRapierSimulation({ simulation: { debugDraw: enabled } });
    simulation.world.spawn({ transform: {}, collider: { shape: { kind: "box" } } });
    simulation.world.resource("physics").debugView = view;
    simulation.step(1);
    assertEquals(simulation.world.resource("debugDraw").buffers.tick.segmentCount, 0);
    simulation.dispose();
  }
});

Deno.test("primitives from slot data: segment counts and colors per shape and body class", async () => {
  const c = PHYSICS_DEBUG_COLORS;
  assertEquals(await drawOnly({ collider: { shape: { kind: "box" } } }), new Map([[c.static, 12]]));
  assertEquals(
    await drawOnly({
      collider: { shape: { kind: "sphere" } },
      rigidBody: { kind: "dynamic", gravityScale: 0 },
    }),
    new Map([[c.dynamic, 48]]),
  );
  assertEquals(
    await drawOnly({
      collider: { shape: { kind: "capsule" } },
      rigidBody: { kind: "kinematicPosition" },
    }),
    new Map([[c.driven, 68]]),
  );
  assertEquals(
    await drawOnly({ collider: { shape: { kind: "cylinder" } } }),
    new Map([[c.static, 36]]),
  );
  assertEquals(
    await drawOnly({ collider: { shape: { kind: "box" }, sensor: true, layer: "trigger" } }),
    new Map([[c.sensor, 12]]),
  );
  assertEquals(
    await drawOnly({ collider: { shape: { kind: "box" }, oneWay: true } }),
    new Map([[c.oneWay, 12 + 5]]),
    "one-way: the shape plus an up arrow",
  );
  const compound = await drawOnly({
    collider: {
      shape: {
        kind: "compound",
        parts: [
          {
            shape: { kind: "box", size: { x: 1, y: 1, z: 1 } },
            position: { x: 1, y: 0, z: 0 },
            rotationDeg: { x: 0, y: 0, z: 0 },
          },
          {
            shape: { kind: "sphere", radius: 0.5 },
            position: { x: -1, y: 0, z: 0 },
            rotationDeg: { x: 0, y: 0, z: 0 },
          },
        ],
      },
    },
  });
  assertEquals(compound, new Map([[c.static, 12 + 48]]));
});

Deno.test("hulls, trimeshes and heightfields are drawn from Rapier's debugRender lines", async () => {
  const counts = await drawOnly({
    collider: {
      shape: {
        kind: "heightfield",
        rows: 3,
        columns: 3,
        heights: [0, 0, 0, 0, 1, 0, 0, 0, 0],
      },
    },
  });
  assert((counts.get(PHYSICS_DEBUG_COLORS.static) ?? 0) > 8);
});

Deno.test("characters: capsule, a ground ray and, in platformer mode, two wall rays", async () => {
  const c = PHYSICS_DEBUG_COLORS;
  const planar = await drawOnly({
    transform: { position: { x: 0, y: 5, z: 0 } },
    characterController: { movement: { mode: "topDown" } },
  });
  assertEquals(planar.get(c.character), 68);
  assertEquals(planar.get(c.airborne), 1, "airborne: red ground ray");
  const platformer = await drawOnly({
    transform: { position: { x: 0, y: 5, z: 0 } },
    characterController: { movement: { mode: "platformer" } },
  });
  assertEquals(platformer.get(c.character), 68 + 2);
});

Deno.test("platform paths and joints are drawn; segments beyond the capacity are dropped by core", async () => {
  const c = PHYSICS_DEBUG_COLORS;
  const path = await drawOnly({
    rigidBody: { kind: "kinematicPosition" },
    platformPath: {
      points: [{ x: 0, y: 0, z: 0 }, { x: 4, y: 0, z: 0 }, { x: 4, y: 4, z: 0 }],
      mode: "loop",
    },
  });
  assertEquals(path.get(c.path), 3, "a loop closes");
  const joint = await drawOnly({
    rigidBody: { kind: "dynamic", gravityScale: 0 },
    joint: { kind: "spherical", other: null },
  });
  assertEquals(joint.get(c.joint), 1);
  const logs = captureLogs();
  try {
    const simulation = await physicsTestRapierSimulation({ simulation: { debugDraw: true } });
    for (let i = 0; i < 800; i++) {
      simulation.world.spawn({
        transform: { position: { x: i * 2, y: 0, z: 0 } },
        collider: { shape: { kind: "box" } },
      });
    }
    simulation.world.resource("physics").debugView = true;
    simulation.step(1);
    const count = simulation.world.resource("debugDraw").buffers.tick.segmentCount;
    assert(count <= 8192 && count > 8000, `${count}`);
    assert(logs.records.some((r) => r.code === "TAE1304"));
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});

/** A floor and `boxes` awake dynamic boxes resting on it, stepped until they touch; the view on. */
async function restingBoxes(boxes: number): Promise<Simulation> {
  const simulation = await physicsTestRapierSimulation({ simulation: { debugDraw: true } });
  const world = simulation.world;
  world.spawn({
    transform: { position: { x: 0, y: -0.5, z: 0 } },
    collider: { shape: { kind: "box", size: { x: 80, y: 1, z: 80 } } },
  });
  for (let i = 0; i < boxes; i++) {
    world.spawn({
      transform: { position: { x: (i % 10) * 2 - 9, y: 0.5, z: Math.floor(i / 10) * 2 - 9 } },
      collider: { shape: { kind: "box" }, layer: "prop" },
      rigidBody: { kind: "dynamic", canSleep: false },
    });
  }
  world.resource("physics").settle();
  world.resource("physics").debugView = true;
  simulation.step(3);
  return simulation;
}

Deno.test("contact points of awake pairs are drawn as 0.1 m crosses of 3 segments", async () => {
  const simulation = await restingBoxes(1);
  const buffer = simulation.world.resource("debugDraw").buffers.tick;
  const crosses: number[] = [];
  for (let i = 0; i < buffer.segmentCount; i++) {
    if (buffer.segmentColors[i] === PHYSICS_DEBUG_COLORS.contact) crosses.push(i);
  }
  assert(crosses.length >= 3, "at least one cross");
  assertEquals(crosses.length % 3, 0, "3 segments per cross");
  const positions = buffer.segmentPositions;
  for (const i of crosses) {
    const length = Math.hypot(
      positions[i * 6 + 3] - positions[i * 6],
      positions[i * 6 + 4] - positions[i * 6 + 1],
      positions[i * 6 + 5] - positions[i * 6 + 2],
    );
    assert(Math.abs(length - 0.1) < 1e-6, `segment length ${length}`);
    const midY = (positions[i * 6 + 1] + positions[i * 6 + 4]) / 2;
    assert(Math.abs(midY) < 0.02, `at the floor contact (y = ${midY})`);
  }
  simulation.dispose();
});

Deno.test("at most 256 contact crosses are drawn per Tick", async () => {
  const simulation = await restingBoxes(100); // about 4 solver contacts each
  const counts = segmentsByColor(simulation);
  assertEquals(counts.get(PHYSICS_DEBUG_COLORS.contact), MAX_DEBUG_CONTACTS * 3);
  simulation.dispose();
});
