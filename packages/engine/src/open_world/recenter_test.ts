/**
 * `engine.recenter` (M13 §6.2): TAE9024 for invalid options, Recenters to the tile at the focus
 * once it is more than the threshold away (one per Tick), the `recentered` event, the focus rules,
 * and invariant 3: World Positions and `game.stateHash()` do not change.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { type EventTypes, ToyArtError } from "@toyart/core";
import { NetRemote } from "@toyart/net";
import { createGame, definePlugin, defineSystem } from "../../mod.ts";
import { openWorldRuntimeOf } from "./open_world_runtime.ts";
import { useOpenWorldSources } from "./open_world_sources.ts";
import { testRecenterTarget } from "./test_support.ts";
import { recenterFocus, resolveFloatingOriginOptions } from "./recenter.ts";

function code(fn: () => unknown): string {
  const error = assertThrows(fn, ToyArtError);
  return error.code;
}

Deno.test("invalid floatingOrigin options throw TAE9024 from createGame", () => {
  assertEquals(
    code(() => createGame({ headless: true, floatingOrigin: { tile: 100 } })),
    "TAE9024",
  );
  assertEquals(code(() => createGame({ headless: true, floatingOrigin: { tile: 0 } })), "TAE9024");
  assertEquals(
    code(() => createGame({ headless: true, floatingOrigin: { threshold: 0 } })),
    "TAE9024",
  );
  assertEquals(
    code(() => createGame({ headless: true, floatingOrigin: { tile: 1024, threshold: 500 } })),
    "TAE9024",
    "the threshold must be at least half the tile",
  );
  assertEquals(
    code(() => createGame({ headless: true, floatingOrigin: { tile: 512, threshold: 600 } })),
    "TAE9024",
    "shading is periodic over 1024 m only: a 512 m tile would move its patterns",
  );
  assertEquals(resolveFloatingOriginOptions(undefined), { threshold: 1000, tile: 1024 });
  assertEquals(resolveFloatingOriginOptions({ tile: 2048, threshold: 1024 }), {
    threshold: 1024,
    tile: 2048,
  });
});

/** A started headless Game that records `recentered` events. */
async function recenterGame() {
  const events: EventTypes["recentered"][] = [];
  const recorder = definePlugin({
    name: "recenterRecorder",
    systems: {
      record: defineSystem({
        phase: "postTick",
        reads: ["recentered"],
        run(_world, ctx) {
          for (const event of ctx.events.read("recentered")) events.push(structuredClone(event));
        },
      }),
    },
  });
  const remote = definePlugin({ name: "remoteMarker", components: [NetRemote] });
  const game = createGame({ headless: true, perspective: "full3d", plugins: [recorder, remote] });
  useOpenWorldSources(game.world, { recenterTarget: testRecenterTarget });
  await game.start();
  return { game, events };
}

Deno.test("a focus 1 km away recenters to its tile; positions and the state hash stay", async () => {
  const { game, events } = await recenterGame();
  try {
    const world = game.world;
    const focus = world.spawn({ transform: { position: { x: 900, y: 3, z: -20 } } });
    game.openWorld.focus = focus.id;
    game.step(1);
    assertEquals(world.resource("floatingOrigin").version, 0, "900 m: no Recenter");
    focus.transform.position.x = 20_400;
    const hash = game.stateHash();
    game.step(1);
    const origin = world.resource("floatingOrigin");
    assertEquals(origin.position, { x: 20_480, y: 0, z: 0 });
    assertEquals(origin.version, 1);
    assertEquals(focus.transform.position, { x: 20_400, y: 3, z: -20 }, "World Positions stay");
    assertEquals(game.stateHash(), hash, "invariant 3");
    assertEquals(events, [{
      from: { x: 0, y: 0, z: 0 },
      to: { x: 20_480, y: 0, z: 0 },
      version: 1,
    }]);
    assertEquals(game.openWorld.stats().recenters, 1);
    assertEquals(game.openWorld.stats().origin, { x: 20_480, y: 0, z: 0 });

    focus.transform.position.z = 1_000_000;
    game.step(1);
    assertEquals(origin.position, { x: 20_480, y: 0, z: 1_000_448 });
    assertEquals(origin.version, 2);
    game.step(3);
    assertEquals(origin.version, 2, "at most one Recenter per due move");
  } finally {
    game.stop();
  }
});

Deno.test("the focus: openWorld.focus, else the lowest local character, else the active camera", async () => {
  const { game } = await recenterGame();
  try {
    const world = game.world;
    const camera = world.spawn({
      transform: { position: { x: 1, y: 0, z: 0 } },
      camera: { active: true },
    });
    const characters = world.query({ with: ["characterController", "transform"] });
    const cameras = world.query({ with: ["camera", "transform"] });
    const focus = () => recenterFocus(world, characters.entities, cameras.entities);
    assertEquals(focus(), camera.transform.position);
    const character = world.spawn({
      transform: { position: { x: 2, y: 0, z: 0 } },
      characterController: {},
    });
    world.flush();
    assertEquals(focus(), character.transform.position);
    world.add(character, "netRemote", {});
    world.flush();
    assertEquals(focus(), camera.transform.position, "a Remote Copy is never the focus");
    const chosen = world.spawn({ transform: { position: { x: 3, y: 0, z: 0 } } });
    openWorldRuntimeOf(world).focus = chosen.id;
    assertEquals(focus(), chosen.transform.position);
    assert(game.openWorld.focus === chosen.id);
  } finally {
    game.stop();
  }
});
