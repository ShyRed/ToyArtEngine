/**
 * The M14 sound garden headless (contract §17.1): `level.sound-garden` loads by Asset ID with its
 * audio Components (tower, pedestal toys, ambience, cave reverb, music box, captioned squeak, the
 * Player's listener); `soundGarden.requestDrop(h)` and KeyB drop the pedestal toys, and a 3 m drop
 * lands with a larger `contactImpact` force than a 1 m drop (what the e2e test's "louder" rests
 * on); `requestTopple()` pushes the tower over.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  createGame,
  definePlugin,
  defineSystem,
  type Entity,
  type EntityId,
  type HeadlessGame,
} from "@toyart/engine";
import { sandboxProject } from "../../toyart.project.ts";
import { DEFAULT_DROP_HEIGHT_M, DROP_TOY_NAMES, PEDESTAL_TOP_Y } from "./sound_garden.ts";

/** Strongest `contactImpact` force per sounding Entity id since the last reset. */
const impacts = new Map<EntityId, number>();

const impactRecorder = definePlugin({
  name: "soundGardenImpactRecorder",
  systems: {
    record: defineSystem({
      phase: "postTick",
      reads: ["contactImpact"],
      run(_world, { events }) {
        for (const hit of events.read("contactImpact")) {
          for (const id of [hit.a, hit.b]) {
            if (id !== null) impacts.set(id, Math.max(impacts.get(id) ?? 0, hit.force));
          }
        }
      },
    }),
  },
});

async function startGarden(): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    project: sandboxProject,
    level: "level.sound-garden",
    plugins: [impactRecorder],
  });
  await game.start();
  return game;
}

function byUid(game: HeadlessGame, uid: string): Entity {
  const id = game.world.resource("stableIds").get(uid);
  assert(id !== null && id !== undefined, `no Entity with Stable ID "${uid}"`);
  return game.world.get(id)!;
}

/** The three pedestal toys, felt, wood, plastic. */
function toys(game: HeadlessGame): Entity[] {
  return DROP_TOY_NAMES.map((name) => {
    const toy = game.world.entities.find((entity) => entity.name?.value === name);
    assert(toy !== undefined, `no toy named ${name}`);
    return toy;
  });
}

Deno.test("level.sound-garden: the audio Components of §17.1", async () => {
  const game = await startGarden();
  try {
    const blocks = game.world.entities.filter((entity) => entity.impactSound !== undefined);
    assertEquals(blocks.length, 12 + 3, "12 tower blocks and 3 pedestal toys");
    for (const block of blocks) {
      assertEquals(block.collider?.impactThreshold, 1);
      assertEquals(block.rigidBody?.kind, "dynamic");
    }
    const families = new Set(
      blocks.filter((b) => b.name === undefined).map((block) => block.mesh?.family),
    );
    assertEquals([...families].sort(), ["felt", "glossyPlastic", "wood"]);
    assertEquals(toys(game).map((toy) => toy.impactSound?.surface), ["felt", "wood", "plastic"]);

    const ambience = byUid(game, "garden-ambience").ambienceZone!;
    assertEquals(ambience.bed, "audio.garden-bed");
    assertEquals(ambience.emitters.map((emitter) => emitter.sound), ["sfx.plink", "sfx.woodClack"]);
    assertEquals(byUid(game, "cave-reverb").reverbZone?.preset, "cave");
    const music = byUid(game, "music-box-tune").audioSource!;
    assertEquals([music.sound, music.loop, music.spatial], ["audio.garden-music", true, true]);
    const squeak = byUid(game, "squeaky-toy").audioSource!;
    assertEquals([squeak.sound, squeak.caption], ["sfx.squeak", "sandbox.captions.squeak"]);
    const player = game.world.entities.find((entity) => entity.playerInput !== undefined);
    assertEquals(player?.audioListener, { active: true });
    assert(game.assets.has("audio.garden-bed") && game.assets.has("audio.garden-music"));
  } finally {
    game.stop();
  }
});

/** Drops the toys from `heightM`, steps until they rest and returns each toy's strongest impact. */
function drop(game: HeadlessGame, heightM: number): number[] {
  game.world.resource("soundGarden").requestDrop(heightM);
  game.step(1);
  for (const toy of toys(game)) {
    assertAlmostEquals(toy.transform!.position.y, PEDESTAL_TOP_Y + heightM + 0.2, 0.05);
  }
  impacts.clear();
  game.step(150);
  return toys(game).map((toy) => impacts.get(toy.id) ?? 0);
}

Deno.test("requestDrop: a 3 m drop hits harder than a 1 m drop, for each Surface", async () => {
  const game = await startGarden();
  try {
    game.step(120); // the toys land from their authored 1 m
    const low = drop(game, 1);
    const high = drop(game, 3);
    for (let i = 0; i < 3; i++) {
      assert(low[i] > 2, `${DROP_TOY_NAMES[i]} 1 m impact ${low[i]} N`);
      assert(high[i] > low[i], `${DROP_TOY_NAMES[i]}: 3 m ${high[i]} N > 1 m ${low[i]} N`);
    }
    for (const toy of toys(game)) {
      assertAlmostEquals(toy.transform!.position.y, PEDESTAL_TOP_Y + 0.2, 0.05, "back on top");
    }
    assertEquals(game.world.resource("soundGarden").drops, 2);
  } finally {
    game.stop();
  }
});

Deno.test("KeyB drops the toys from the default height; requestTopple pushes the tower", async () => {
  const game = await startGarden();
  try {
    game.step(120);
    game.input.press("soundGardenDrop", { ticks: 1 });
    game.step(1);
    for (const toy of toys(game)) {
      assertAlmostEquals(
        toy.transform!.position.y,
        PEDESTAL_TOP_Y + DEFAULT_DROP_HEIGHT_M + 0.2,
        0.05,
      );
    }
    const top = byUid(game, "tower-block-12");
    const before = { ...top.transform!.position };
    game.world.resource("soundGarden").requestTopple();
    game.step(180);
    const after = top.transform!.position;
    assert(Math.hypot(after.x - before.x, after.y - before.y) > 0.5, "the top block fell");
  } finally {
    game.stop();
  }
});
