/**
 * Collider shapes (PHY-03; M02 contract §4.4): every shape kind, the auto-fit table, compounds,
 * transform.scale, and the build problems TAE6102 / TAE6106.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  captureLogs,
  type DeepPartial,
  defineComponent,
  definePlugin,
  field,
  type Simulation,
  type SpawnData,
  type Vec3,
} from "@toyart/core";
import type { PhysicsWorldState } from "../physics_world_state.ts";
import { physicsTestRapierSimulation } from "../testing/physics_test_plugin.ts";
import type { RapierBackend } from "./rapier_backend.ts";

const O = { x: 0, y: 0, z: 0 };

/** A stand-in for render's mesh (physics reads mesh by name only, §13). */
const meshPlugin = definePlugin({
  name: "meshStandIn",
  components: [
    defineComponent("mesh", {
      doc: "Test stand-in for the render mesh.",
      fields: {
        shape: field.string({ default: "box" }),
        size: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
        cornerRadius: field.number({ default: 0 }),
      },
    }),
  ],
});

function plain(v: Vec3 | null): Vec3 | null {
  return v === null ? null : { x: v.x, y: v.y, z: v.z };
}

function backendOf(simulation: Simulation): RapierBackend {
  return (simulation.world.resource("physics") as PhysicsWorldState).backend as RapierBackend;
}

/** Spawn a static collider and return its Rapier collider. */
function staticCollider(simulation: Simulation, data: DeepPartial<SpawnData>) {
  const entity = simulation.world.spawn({ transform: {}, ...data } as SpawnData);
  return { entity, collider: backendOf(simulation).slotOf(entity.id)?.collider ?? null };
}

/** World y of the first hit straight down at (x, z), or null. */
function topAt(simulation: Simulation, x: number, z: number): number | null {
  return simulation.world.resource("physics").raycast({ x, y: 50, z }, { x: 0, y: -1, z: 0 }, 100)
    ?.point.y ?? null;
}

Deno.test("primitives: full sizes in data, half extents in Rapier, scaled by transform.scale", async () => {
  const simulation = await physicsTestRapierSimulation();
  const box = staticCollider(simulation, {
    transform: { scale: { x: 1, y: 2, z: 1 } },
    collider: { shape: { kind: "box", size: { x: 2, y: 1, z: 4 } } },
  }).collider!;
  assertEquals(box.shapeType(), 1);
  assertEquals(plain(box.halfExtents()), { x: 1, y: 1, z: 2 });
  const sphere = staticCollider(simulation, {
    transform: { scale: { x: 2, y: 2, z: 2 } },
    collider: { shape: { kind: "sphere", radius: 0.5 } },
  }).collider!;
  assertEquals(sphere.shapeType(), 0);
  assertAlmostEquals(sphere.radius(), 1, 1e-6);
  const capsule = staticCollider(simulation, {
    collider: { shape: { kind: "capsule", height: 2, radius: 0.5 } },
  }).collider!;
  assertEquals(capsule.shapeType(), 2);
  assertAlmostEquals(capsule.halfHeight(), 0.5, 1e-6);
  const cylinder = staticCollider(simulation, {
    collider: { shape: { kind: "cylinder", height: 2, radius: 0.5 } },
  }).collider!;
  assertEquals(cylinder.shapeType(), 10);
  assertAlmostEquals(cylinder.halfHeight(), 1, 1e-6);
  simulation.dispose();
});

Deno.test("the auto-fit table follows mesh.shape and mesh.size × scale", async () => {
  const simulation = await physicsTestRapierSimulation({ plugins: [meshPlugin] });
  const auto = (shape: string, size = { x: 2, y: 1, z: 1 }, extra: object = {}) =>
    staticCollider(simulation, {
      collider: { shape: { kind: "auto" } },
      mesh: { shape, size, ...extra },
    } as DeepPartial<SpawnData>).collider!;
  assertEquals(plain(auto("box").halfExtents()), { x: 1, y: 0.5, z: 0.5 });
  const rounded = auto("roundedBox", { x: 2, y: 1, z: 1 }, { cornerRadius: 0.1 });
  assertEquals(rounded.shapeType(), 12);
  assertAlmostEquals(rounded.roundRadius(), 0.1, 1e-6);
  assertAlmostEquals(auto("sphere").radius(), 1, 1e-6, "max(size) / 2");
  const capsule = auto("capsule", { x: 0.6, y: 2, z: 0.4 });
  assertAlmostEquals(capsule.radius(), 0.3, 1e-6);
  assertAlmostEquals(capsule.halfHeight(), 0.7, 1e-6);
  assertEquals(auto("cylinder", { x: 1, y: 3, z: 1 }).shapeType(), 10);
  const cone = auto("cone", { x: 1, y: 3, z: 1 });
  assertEquals(cone.shapeType(), 11);
  assertAlmostEquals(cone.halfHeight(), 1.5, 1e-6);
  assertEquals(plain(auto("torus", { x: 2, y: 0.5, z: 2 }).halfExtents()), { x: 1, y: 0.25, z: 1 });
  simulation.dispose();
});

Deno.test("convex hulls, trimeshes and heightfields are hit where their data says", async () => {
  const simulation = await physicsTestRapierSimulation();
  staticCollider(simulation, {
    transform: { position: { x: 0, y: 0, z: 0 } },
    collider: {
      shape: {
        kind: "convexHull",
        points: [
          { x: -0.5, y: 0, z: -0.5 },
          { x: 0.5, y: 0, z: -0.5 },
          { x: 0, y: 0, z: 0.5 },
          { x: 0, y: 2, z: 0 },
        ],
      },
    },
  });
  staticCollider(simulation, {
    transform: { position: { x: 10, y: 0, z: 0 }, scale: { x: 1, y: 2, z: 1 } },
    collider: {
      shape: {
        kind: "trimesh",
        vertices: [
          { x: -1, y: 0.25, z: -1 },
          { x: 1, y: 0.25, z: -1 },
          { x: 1, y: 0.25, z: 1 },
          { x: -1, y: 0.25, z: 1 },
        ],
        indices: [0, 2, 1, 0, 3, 2],
      },
    },
  });
  // rows along Z, columns along X: the row at +Z is 1 m high.
  staticCollider(simulation, {
    transform: { position: { x: 20, y: 0, z: 0 } },
    collider: {
      shape: {
        kind: "heightfield",
        rows: 2,
        columns: 3,
        heights: [0, 0, 0, 1, 1, 1],
        size: { x: 4, y: 1, z: 4 },
      },
    },
  });
  simulation.world.resource("physics").settle();
  assertAlmostEquals(topAt(simulation, 0, 0)!, 2, 1e-3);
  assertAlmostEquals(topAt(simulation, 10, 0)!, 0.5, 1e-3, "trimesh scaled by transform.scale");
  assertAlmostEquals(topAt(simulation, 20, 1.9)!, 0.975, 0.01);
  assertAlmostEquals(topAt(simulation, 20, -1.9)!, 0.025, 0.01);
  simulation.dispose();
});

Deno.test("a compound builds one Rapier shape from its parts", async () => {
  const simulation = await physicsTestRapierSimulation();
  const { collider } = staticCollider(simulation, {
    collider: {
      shape: {
        kind: "compound",
        parts: [
          {
            shape: { kind: "box", size: { x: 1, y: 1, z: 1 } },
            position: { x: -2, y: 0, z: 0 },
            rotationDeg: O,
          },
          {
            shape: { kind: "sphere", radius: 0.5 },
            position: { x: 2, y: 1, z: 0 },
            rotationDeg: O,
          },
        ],
      },
    },
  });
  assertEquals(collider!.shapeType(), 8);
  simulation.world.resource("physics").settle();
  assertAlmostEquals(topAt(simulation, -2, 0)!, 0.5, 1e-3);
  assertAlmostEquals(topAt(simulation, 2, 0)!, 1.5, 1e-3);
  assertEquals(topAt(simulation, 0, 0), null, "nothing between the parts");
  simulation.dispose();
});

Deno.test("bad shape data logs TAE6102, auto without mesh TAE6106, and builds no collider", async () => {
  const logs = captureLogs();
  try {
    const simulation = await physicsTestRapierSimulation();
    const bad: DeepPartial<SpawnData>[] = [
      {
        collider: {
          shape: { kind: "trimesh", vertices: [{ x: 0, y: 0, z: 0 }], indices: [0, 1, 2] },
        },
      },
      { collider: { shape: { kind: "trimesh", vertices: [O, O, O], indices: [0, 1] } } },
      { collider: { shape: { kind: "heightfield", rows: 2, columns: 2, heights: [0, 0, 0] } } },
      { collider: { shape: { kind: "convexHull", points: [O, O] } } },
      {
        rigidBody: { kind: "dynamic" },
        collider: {
          shape: {
            kind: "trimesh",
            vertices: [O, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }],
            indices: [0, 1, 2],
          },
        },
      },
      { collider: { shape: { kind: "auto" } } },
    ];
    const entities = bad.map((data) => staticCollider(simulation, data));
    for (const { collider } of entities) assertEquals(collider, null);
    const codes = logs.records.map((r) => r.code).filter((c) => c === "TAE6102" || c === "TAE6106");
    assertEquals(codes, ["TAE6102", "TAE6102", "TAE6102", "TAE6102", "TAE6102", "TAE6106"]);
    // The dynamic body with the refused trimesh still exists as a point body.
    assert(backendOf(simulation).slotOf(entities[4].entity.id)!.body !== null);
    simulation.step(2);
    assertEquals(
      logs.records.filter((r) => r.code === "TAE6102").length,
      5,
      "logged once per change",
    );
    simulation.dispose();
  } finally {
    logs.dispose();
  }
});
