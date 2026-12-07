/**
 * `spawnDecal` and Plugin "kitDecals" (M16 contract §16) in a headless Game: the decal Entity sits
 * at the surface point with local +Y along the normal and the texture turned by `rotationDeg`, the
 * options reach the `decal` Component (defaults otherwise), a zero normal is TAE9032, the
 * Component is visual and never saved, and headless Games keep decal Entities (lifetimes included)
 * and draw nothing.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { createGame, isToyArtError, type Quat, type Vec3 } from "../../../mod.ts";
import { createKitPlugin } from "../kit_plugin.ts";
import { decalRotation, spawnDecal } from "./spawn_decal.ts";

/** `v` rotated by the unit quaternion `q`. */
function rotate(q: Readonly<Quat>, v: Readonly<Vec3>): Vec3 {
  const { x, y, z, w } = q;
  const tx = 2 * (y * v.z - z * v.y);
  const ty = 2 * (z * v.x - x * v.z);
  const tz = 2 * (x * v.y - y * v.x);
  return {
    x: v.x + w * tx + (y * tz - z * ty),
    y: v.y + w * ty + (z * tx - x * tz),
    z: v.z + w * tz + (x * ty - y * tx),
  };
}

function assertVec(actual: Vec3, expected: Vec3, message?: string): void {
  assertAlmostEquals(actual.x, expected.x, 1e-9, message);
  assertAlmostEquals(actual.y, expected.y, 1e-9, message);
  assertAlmostEquals(actual.z, expected.z, 1e-9, message);
}

async function startGame() {
  const game = createGame({
    headless: true,
    plugins: [createKitPlugin({ features: ["decals"] })],
  });
  await game.start();
  return game;
}

Deno.test("spawnDecal places a decal Entity facing −normal with the given options", async () => {
  const game = await startGame();
  try {
    const id = spawnDecal(game.world, {
      texture: "texture.splat",
      position: { x: 1, y: 2, z: 3 },
      normal: { x: 0, y: 0, z: 5 },
      size: { x: 2, y: 0.25, z: 2 },
      color: "#ff8800",
      opacity: 0.5,
      lifetimeS: 4,
    });
    const entity = game.world.get(id)!;
    assertEquals(entity.transform!.position, { x: 1, y: 2, z: 3 });
    const rotation = entity.transform!.rotation;
    assertVec(rotate(rotation, { x: 0, y: 1, z: 0 }), { x: 0, y: 0, z: 1 }, "+Y along the normal");
    assertEquals(entity.decal!.texture, "texture.splat");
    assertEquals(entity.decal!.size, { x: 2, y: 0.25, z: 2 });
    assertEquals(entity.decal!.color, "#ff8800");
    assertEquals(entity.decal!.opacity, 0.5);
    assertEquals(entity.decal!.lifetimeS, 4);
    assertEquals(entity.decal!.fadeOutS, 1, "default");
    assertEquals(entity.decal!.order, 0, "default");

    const plain = game.world.get(spawnDecal(game.world, {
      texture: "texture.splat",
      position: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
    }))!;
    assertEquals(plain.decal!.size, { x: 1, y: 0.5, z: 1 });
    assertEquals([plain.decal!.opacity, plain.decal!.lifetimeS], [1, 0]);
  } finally {
    game.stop();
  }
});

Deno.test("decalRotation: shortest arc onto the normal, then the spin around it", () => {
  const out = { x: 0, y: 0, z: 0, w: 1 };
  for (const normal of [{ x: 1, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 1, y: 1, z: -1 }]) {
    const length = Math.hypot(normal.x, normal.y, normal.z);
    const q = decalRotation(out, normal, 37);
    assertVec(
      rotate(q, { x: 0, y: 1, z: 0 }),
      { x: normal.x / length, y: normal.y / length, z: normal.z / length },
    );
  }
  // On a floor, 90° turns the texture's +X toward −Z (right-handed, about +Y).
  assertVec(rotate(decalRotation(out, { x: 0, y: 1, z: 0 }, 90), { x: 1, y: 0, z: 0 }), {
    x: 0,
    y: 0,
    z: -1,
  });
});

Deno.test("spawnDecal: a zero normal is TAE9032; field ranges are checked by the schema", async () => {
  const game = await startGame();
  try {
    const error = assertThrows(() =>
      spawnDecal(game.world, {
        texture: "texture.splat",
        position: { x: 0, y: 0, z: 0 },
        normal: { x: 0, y: 0, z: 0 },
      })
    );
    assert(isToyArtError(error, "TAE9032"), String(error));
    const range = assertThrows(() =>
      spawnDecal(game.world, {
        texture: "texture.splat",
        position: { x: 0, y: 0, z: 0 },
        normal: { x: 0, y: 1, z: 0 },
        opacity: 2,
      })
    );
    assert(isToyArtError(range, "TAE1003"), String(range));
  } finally {
    game.stop();
  }
});

Deno.test("headless: decal Entities stay (lifetimes included); the Component is visual, not saved", async () => {
  const game = await startGame();
  try {
    const id = spawnDecal(game.world, {
      texture: "texture.splat",
      position: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
      lifetimeS: 0.1,
    });
    game.step(120);
    assert(game.world.get(id) !== undefined, "headless Games draw nothing and keep decals");
    const definition = game.registry.component("decal")!;
    assertEquals([definition.visual, definition.persist], [true, false]);
    assertEquals(game.registry.plugins().some((plugin) => plugin.name === "kitDecals"), true);
  } finally {
    game.stop();
  }
});
