/**
 * Collectibles (M16 contract §5): the offline collect (by radius and by sensor, despawn or local
 * respawn, the tally, VFX), the magnet, and the online path (optimistic hide, `PickUp`, the
 * confirmation, the rollback with a toast, no second collect while waiting, another Player's
 * `ItemPickedUp` VFX).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { definePlugin, defineResource } from "@toyart/core";
import { GameActionError } from "@toyart/net";
import { kitPlugins } from "../kit_plugin.ts";
import { capture, enterTrigger, goOnline, kitGame, settle } from "../combat/kit_test_support.ts";

/** A stand-in for the items feature's offline tally (`addLocal`). */
function tallyPlugin(tally: Map<string, number>) {
  return definePlugin({
    name: "kitTestTally",
    doc: "A kitItems stand-in recording addLocal.",
    resources: [
      defineResource("kitItems", {
        doc: "Test tally.",
        create: () => ({
          count: (item: string) => tally.get(item) ?? 0,
          version: 0,
          onChange: () => () => {},
          addLocal: (item: string, count: number) =>
            tally.set(item, (tally.get(item) ?? 0) + count),
        }),
      }),
    ],
  });
}

Deno.test("offline, touching a collectible collects it: tally, event, burst, despawn", () => {
  const tally = new Map<string, number>();
  const game = kitGame([kitPlugins.pickups(), tallyPlugin(tally)]);
  try {
    const world = game.world;
    const hero = world.spawn({ transform: {}, playerInput: {} });
    const coin = world.spawn({
      transform: { position: { x: 0.5, y: 0, z: 0 } },
      collectible: { item: "coin", count: 2, magnetRadiusM: 0 },
    });
    const far = world.spawn({
      transform: { position: { x: 9, y: 0, z: 0 } },
      collectible: { item: "gem", magnetRadiusM: 0 },
    });
    const collected = capture(game, "itemCollected");
    const bursts = capture(game, "particleBurst");
    game.step(1);
    assertEquals(world.get(coin.id), undefined, "despawned");
    assertEquals(collected.poll(), [
      { entity: coin.id, actor: hero.id, item: "coin", count: 2, confirmed: true },
    ]);
    assertEquals(tally.get("coin"), 2);
    assertEquals(bursts.poll().map((burst) => burst.preset), ["collectBurst"]);
    enterTrigger(game, far.id, hero.id);
    game.step(1);
    assertEquals(world.get(far.id), undefined, "a sensor enter collects too");
    assertEquals(tally.get("gem"), 1);
  } finally {
    game.stop();
  }
});

Deno.test("with respawnS a collectible hides without its collider and comes back home", () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    const world = game.world;
    const hero = world.spawn({ transform: {}, playerInput: {} });
    const coin = world.spawn({
      transform: { position: { x: 1.5, y: 0, z: 0 } },
      collider: { sensor: true, layer: "pickup" },
      collectible: { item: "coin", respawnS: 0.1 },
    });
    game.step(20); // the magnet pulls it in, then it is collected
    assert(coin.hidden !== undefined, "hidden");
    assertEquals(coin.collider, undefined, "collider removed");
    hero.transform.position.x = 20; // walk away so it is not collected again
    game.step(6);
    assertEquals(coin.hidden, undefined, "shown again");
    assertEquals(coin.collider?.layer, "pickup");
    assertEquals(coin.transform.position, { x: 1.5, y: 0, z: 0 }, "back at its authored position");
  } finally {
    game.stop();
  }
});

Deno.test("the magnet pulls toward the nearest local Character and makes bodies kinematic", () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    const world = game.world;
    const hero = world.spawn({ transform: {}, playerInput: {} });
    const coin = world.spawn({
      transform: { position: { x: 1.8, y: 0, z: 0 } },
      rigidBody: { kind: "dynamic" },
      collectible: { item: "coin", collectRadiusM: 0.1, magnetRadiusM: 2, magnetSpeedMps: 6 },
    });
    game.step(1);
    assert(Math.abs(coin.transform.position.x - 1.7) < 1e-9, String(coin.transform.position.x));
    assertEquals(coin.rigidBody.kind, "kinematicPosition");
    hero.transform.position.x = -10;
    game.step(1);
    assertEquals(coin.rigidBody.kind, "dynamic", "released");
  } finally {
    game.stop();
  }
});

function onlineCoin(game: ReturnType<typeof kitGame>) {
  const world = game.world;
  const hero = world.spawn({ transform: {}, playerInput: { slot: 0 } });
  const coin = world.spawn({
    transform: { position: { x: 0.3, y: 0, z: 0 } },
    collectible: { item: "coin", magnetRadiusM: 0 },
    networked: {},
    netEntity: { netId: 12, owner: 0 },
    netRemote: {},
  });
  return { hero, coin };
}

Deno.test("online, a pickup is optimistic, then confirmed by PickUp", async () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    const room = goOnline(game);
    const { hero, coin } = onlineCoin(game);
    const collected = capture(game, "itemCollected");
    game.step(1);
    assert(coin.hidden !== undefined, "hidden at once");
    assertEquals(room.calls.map((call) => [call.action, call.request, call.player]), [
      ["PickUp", { netId: 12 }, 0],
    ]);
    game.step(3);
    assertEquals(room.calls.length, 1, "not collected again while waiting");
    room.calls[0].resolve({ itemId: "coin", count: 1 });
    await settle();
    game.step(1);
    assertEquals(collected.poll().map((event) => [event.entity, event.actor, event.confirmed]), [
      [coin.id, hero.id, false],
      [coin.id, hero.id, true],
    ]);
  } finally {
    game.stop();
  }
});

Deno.test("online, a refused pickup shows the collectible again with a toast", async () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    const room = goOnline(game);
    const { hero, coin } = onlineCoin(game);
    const rejected = capture(game, "itemRejected");
    game.step(1);
    hero.transform.position.x = 10;
    room.calls[0].reject(
      new GameActionError("PickUp", { code: "TAE8967", key: "engine.kit.tooFar", params: {} }),
    );
    await settle();
    game.step(1);
    assertEquals(coin.hidden, undefined, "shown again");
    assertEquals(rejected.poll(), [{
      entity: coin.id,
      actor: hero.id,
      item: "coin",
      code: "TAE8967",
    }]);
    assertEquals(game.ui.toasts.count, 1);
  } finally {
    game.stop();
  }
});

Deno.test("another Player's ItemPickedUp plays the collectible's burst here", () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    const room = goOnline(game, 1);
    const coin = game.world.spawn({
      transform: { position: { x: 4, y: 0, z: 0 } },
      collectible: { item: "coin" },
      networked: {},
      netEntity: { netId: 30, owner: 0 },
      netRemote: {},
    });
    const bursts = capture(game, "particleBurst");
    game.step(1); // subscribes
    room.event("ItemPickedUp", { netId: 30, playerId: 2, itemId: "coin", count: 1 });
    room.event("ItemPickedUp", { netId: 30, playerId: 1, itemId: "coin", count: 1 });
    game.step(1);
    assertEquals(bursts.poll().map((burst) => [burst.preset, burst.position.x]), [[
      "collectBurst",
      coin.transform.position.x,
    ]], "only for the other Player's pickup");
  } finally {
    game.stop();
  }
});
