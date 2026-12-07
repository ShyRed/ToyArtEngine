/**
 * Collectibles (M16 contract §5): the offline collect (by radius and by sensor, despawn or local
 * respawn, the tally, VFX), the magnet, and the online path (optimistic hide, `PickUp`, the
 * confirmation, the rollback with a toast, no second collect while waiting, another Player's
 * `ItemPickedUp` VFX).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { GameActionError } from "@toyart/net";
import { createItemsPlugin } from "../items/items_plugin.ts";
import { kitPlugins } from "../kit_plugin.ts";
import { capture, enterTrigger, goOnline, kitGame, settle } from "../combat/kit_test_support.ts";
import { PRUNE_EVERY_TICKS } from "../prune_despawned.ts";
import { pickupsRuntimeOf } from "./pickups_state.ts";
import { MAGNET_LEASH_M } from "./magnet_system.ts";
import { PICKUP_RETRY_S } from "./pickup_online.ts";

Deno.test("offline, touching a collectible collects it: tally, event, burst, despawn", () => {
  const game = kitGame([kitPlugins.pickups(), createItemsPlugin()]);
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
    assertEquals(world.resource("kitItems").count("coin"), 2);
    assertEquals(bursts.poll().map((burst) => burst.preset), ["collectBurst"]);
    enterTrigger(game, far.id, hero.id);
    game.step(1);
    assertEquals(world.get(far.id), undefined, "a sensor enter collects too");
    assertEquals(world.resource("kitItems").count("gem"), 1);
  } finally {
    game.stop();
  }
});

Deno.test("a collectible is collected once in a Tick: trigger plus radius, two triggers", () => {
  const game = kitGame([kitPlugins.pickups(), createItemsPlugin()]);
  try {
    const world = game.world;
    const hero = world.spawn({ transform: {}, playerInput: { slot: 0 } });
    const other = world.spawn({ transform: { position: { x: 30, y: 0, z: 0 } }, playerInput: {} });
    const coin = world.spawn({
      transform: { position: { x: 0.5, y: 0, z: 0 } },
      collectible: { item: "coin", magnetRadiusM: 0 },
    });
    const gem = world.spawn({
      transform: { position: { x: 15, y: 0, z: 0 } },
      collectible: { item: "gem", magnetRadiusM: 0 },
    });
    const collected = capture(game, "itemCollected");
    enterTrigger(game, coin.id, hero.id); // and the hero is within its collectRadiusM
    enterTrigger(game, gem.id, hero.id);
    enterTrigger(game, gem.id, other.id);
    game.step(1);
    assertEquals(collected.poll().map((event) => event.item).sort(), ["coin", "gem"]);
    assertEquals(world.resource("kitItems").count("coin"), 1);
    assertEquals(world.resource("kitItems").count("gem"), 1);
  } finally {
    game.stop();
  }
});

Deno.test("records of collectibles despawned by Game code are pruned", () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    const world = game.world;
    world.spawn({ transform: { position: { x: 50, y: 0, z: 0 } }, playerInput: {} });
    const coin = world.spawn({ transform: {}, collectible: { item: "coin" } });
    game.step(1);
    const records = pickupsRuntimeOf(world).records;
    assert(records.has(coin.id), "the magnet made a record");
    world.despawn(coin);
    game.step(PRUNE_EVERY_TICKS + 1);
    assertEquals(records.has(coin.id), false);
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

Deno.test("ItemPickedUp of this connection's guest seat plays no second burst", () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    const room = goOnline(game, 1);
    room.seats.push([1, 5]); // Local Player 2 sits in the Room as Player 5
    game.world.spawn({
      transform: { position: { x: 4, y: 0, z: 0 } },
      collectible: { item: "coin" },
      networked: {},
      netEntity: { netId: 30, owner: 0 },
      netRemote: {},
    });
    const bursts = capture(game, "particleBurst");
    game.step(1); // subscribes
    room.event("ItemPickedUp", { netId: 30, playerId: 5, itemId: "coin", count: 1 });
    game.step(1);
    assertEquals(bursts.poll(), [], "the guest seat's own pickup played optimistically");
  } finally {
    game.stop();
  }
});

Deno.test("online, the magnet keeps a server-checked collectible within its leash", () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    goOnline(game);
    const hero = game.world.spawn({ transform: {}, playerInput: { slot: 0 } });
    const coin = game.world.spawn({
      transform: { position: { x: 2.5, y: 0, z: 0 } },
      collectible: { item: "coin", collectRadiusM: 0.1, magnetRadiusM: 3, magnetSpeedMps: 6 },
      networked: {},
      netEntity: { netId: 12, owner: 0 },
      netRemote: {},
    });
    game.step(60);
    assertAlmostEquals(coin.transform.position.x, 2.5 - MAGNET_LEASH_M, 1e-9);
    assert(hero.transform.position.x === 0);
  } finally {
    game.stop();
  }
});

Deno.test("online, a refused pickup goes back home and waits before the next PickUp", async () => {
  const game = kitGame([kitPlugins.pickups()]);
  try {
    const room = goOnline(game);
    const { coin } = onlineCoin(game);
    game.step(1);
    coin.transform.position.x = 0.1; // as if pulled
    room.calls[0].reject(
      new GameActionError("PickUp", { code: "TAE8967", key: "engine.kit.tooFar", params: {} }),
    );
    await settle();
    game.step(1);
    assertEquals(coin.transform.position.x, 0.3, "back at its home");
    game.step(Math.ceil(game.time.tickRate * PICKUP_RETRY_S) - 2);
    assertEquals(room.calls.length, 1, "no new PickUp while waiting");
    game.step(3);
    assertEquals(room.calls.length, 2, "collected again after the wait");
  } finally {
    game.stop();
  }
});
