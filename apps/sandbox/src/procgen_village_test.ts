/**
 * The M11 sandbox content headless (contract §16 exit criteria 3, 4 and 6): the `village.sample`
 * Recipe places at least 10 houses (cottages and towers), trees, rocks, bushes and a meadow on
 * 64 m; `grass.field-10k` places exactly 10,000 grass tufts in at most 3 meshes; `tree.tall-pine`
 * extends `tree.cone-fir` without code. `level.procgen-village` and `level.procgen-grass` load by
 * Asset ID with their Recipe Entities, and the village's garden gets Kit Grid colliders.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  createGame,
  type HeadlessGame,
  type InstanceBatch,
  type RecipeOutput,
} from "@toyart/engine";
import { sandboxProject } from "../toyart.project.ts";

/** Instances per Recipe name prefix ("house.", "tree.") of a Recipe output. */
function instancesOf(output: RecipeOutput, prefix: string): number {
  return output.batches
    .filter((batch: InstanceBatch) => batch.meshKey.startsWith(prefix))
    .reduce((sum: number, batch: InstanceBatch) => sum + batch.transforms.length / 5, 0);
}

async function sandboxGame(level?: string): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    project: sandboxProject,
    ...(level === undefined ? {} : { level }),
  });
  await game.start();
  return game;
}

Deno.test("village.sample places at least 10 houses, trees, rocks, bushes and a meadow on 64 m", async () => {
  const game = await sandboxGame();
  try {
    assertEquals(game.generation.recipes.originOf("village.sample"), "project");
    const output = await game.generation.run("village.sample", {
      seed: 2026,
      input: { size: { x: 64, y: 64 } },
    });
    const houses = instancesOf(output, "house.");
    assert(houses >= 10, `${houses} houses`);
    assert(instancesOf(output, "house.cottage") > 0 && instancesOf(output, "house.tower") > 0);
    for (const prefix of ["tree.", "rock.", "bush.", "grass.", "flower."]) {
      assert(instancesOf(output, prefix) > 0, `no ${prefix} instances`);
    }
    assert(instancesOf(output, "tree.tall-pine") > 0, "the Project's own tree is placed");
    // Every instance stays on the 64 m area.
    for (const batch of output.batches) {
      for (let i = 0; i < batch.transforms.length; i += 5) {
        assert(Math.abs(batch.transforms[i]) <= 32 && Math.abs(batch.transforms[i + 2]) <= 32);
      }
    }
    // With the garden of level.procgen-village as an avoid shape there are still 10 houses.
    const avoiding = await game.generation.run("village.sample", {
      seed: 2026,
      input: {
        size: { x: 64, y: 64 },
        avoid: [{ kind: "rect", min: { x: -4.5, y: -4.5 }, max: { x: 4.5, y: 4.5 } }],
      },
    });
    assert(instancesOf(avoiding, "house.") >= 10, `${instancesOf(avoiding, "house.")} houses`);
  } finally {
    game.stop();
  }
});

Deno.test("grass.field-10k places exactly 10,000 grass tufts in at most 3 meshes", async () => {
  const game = await sandboxGame();
  try {
    const output = await game.generation.run("grass.field-10k", {
      seed: 10,
      input: { size: { x: 40, y: 40 } },
    });
    assertEquals(instancesOf(output, "grass.tuft"), 10_000);
    assert(output.batches.length <= 3, `${output.batches.length} batches`);
    assertEquals(output.meshes.length, output.batches.length);
  } finally {
    game.stop();
  }
});

Deno.test("tree.tall-pine extends tree.cone-fir with no code", async () => {
  const game = await sandboxGame();
  try {
    const document = game.generation.recipes.get("tree.tall-pine");
    assertEquals(document.extends, "tree.cone-fir");
    const output = await game.generation.run("tree.tall-pine", { seed: 1 });
    assertEquals(output.meshes.length, 1);
    const bounds = output.meshes[0].mesh.bounds;
    assert(bounds.max.y >= 5, `a tall tree: ${bounds.max.y} m`);
  } finally {
    game.stop();
  }
});

Deno.test("level.procgen-village: the village Recipe Entity and a walled garden with colliders", async () => {
  const game = await sandboxGame("level.procgen-village");
  try {
    const village = game.world.entities.find((e) => e.recipe?.recipe === "village.sample");
    assert(village !== undefined, "the village Recipe Entity");
    assertEquals(village.recipe!.size, { x: 64, y: 64 });
    const kits = game.world.entities.filter((e) => e.kitGrid !== undefined).map((e) => e.kitGrid!);
    assertEquals(kits.map((k) => k.kit).sort(), ["kit.hedge", "kit.stone-path"]);
    game.step(1);
    const colliders = game.world.entities.filter((e) =>
      e.uid === undefined && e.collider !== undefined && e.rigidBody?.kind === "fixed"
    );
    // 32 hedge cells (4 corners with two arms) and 7 path rows.
    assertEquals(colliders.length, 32 + 4 + 7);
  } finally {
    game.stop();
  }
});

Deno.test("level.procgen-grass: only the grass Recipe Entity, a ground and a camera", async () => {
  const game = await sandboxGame("level.procgen-grass");
  try {
    const grass = game.world.entities.filter((e) => e.recipe !== undefined);
    assertEquals(grass.map((e) => e.recipe!.recipe), ["grass.field-10k"]);
    assertEquals(game.world.entities.filter((e) => e.kitGrid !== undefined).length, 0);
  } finally {
    game.stop();
  }
});
