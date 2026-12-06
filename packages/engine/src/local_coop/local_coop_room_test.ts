/**
 * Local Players in a Room (M20 contract §11.5, §15.1) over the fake Game server and fake realtime
 * server: two Local Players on one connection. Joining Player 2 sends `AddLocalPlayer`; the
 * answer `LocalPlayerAdded` seats it (`game.room.localPlayers`) and binds Character 2's
 * `netEntity` to the seat's Player Character record; leaving removes the seat; a refusal (`full`)
 * makes Player 2 leave again with the `coop.roomFull` toast.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import { createFakeServer } from "../../../net/src/testing/fake_server.ts";
import { createFakeRealtimeServer } from "../../../net/src/testing/fake_realtime_server.ts";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import { createGame } from "../create_game.ts";
import type { HeadlessGame } from "../game.ts";
import {
  coopLevel,
  type FakePad,
  fakePad,
  slotCharacter,
  SOUTH,
  tap,
} from "./local_coop_test_kit.ts";

setLogLevel("physics", "error");
setLogLevel("net", "warn");

const LEVEL = coopLevel("coopRoom", [slotCharacter(0, -2), slotCharacter(1, 2)]);

function withHealth(fetchFn: typeof fetch): typeof fetch {
  return (input, init) =>
    new URL(String(input)).pathname === "/healthz"
      ? Promise.resolve(Response.json({ status: "ok" }))
      : fetchFn(input, init);
}

/** Steps the Game a Frame at a time (letting the fake sockets answer) until `condition` holds. */
async function until(game: HeadlessGame, condition: () => boolean, limit = 400): Promise<void> {
  for (let turn = 0; turn < limit && !condition(); turn++) {
    game.step(1);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  assert(condition(), "the condition never held");
}

/** A started two-Player-capable Game in a fake Room of at most `maxPlayers`. */
async function roomGame(maxPlayers = 8) {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer({ maxPlayers });
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    serverUrl: http.url,
    account: { enabled: true },
    net: { fetch: withHealth(http.fetch), webSocket: realtime.webSocket },
    multiplayer: { mode: "auto" },
    levels: { coopRoom: LEVEL },
    level: LEVEL,
    ui: { document: new FakeUiDocument() },
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  await until(game, () => game.room.info !== null);
  pads[0].stick(0.9, 0);
  game.step(1);
  pads[0].stick(0, 0);
  return { game, realtime, pads };
}

Deno.test("Player 2 joins the Room as a guest seat whose record binds Character 2", async () => {
  const { game, realtime, pads } = await roomGame();
  try {
    assertEquals(game.room.localPlayers.size, 1, "slot 0 is the primary Player");
    tap(game, pads[1], SOUTH);
    assertEquals(game.localPlayers.count, 2);
    await until(game, () => game.room.localPlayers.has(1));
    const requests = realtime.receivedOf("AddLocalPlayer");
    assertEquals(requests.length, 1);
    assertEquals(requests[0].slot, 1);
    assert(game.room.localPlayers.get(1) !== game.room.localPlayers.get(0));

    const character = game.localPlayers.character(1)!;
    await until(game, () => game.world.get(character)?.netEntity !== undefined);
    assertEquals(game.world.get(character)!.netEntity!.owner, game.room.localPlayers.get(1));

    game.localPlayers.leave(1);
    await until(game, () => !game.room.localPlayers.has(1));
    assertEquals(realtime.receivedOf("RemoveLocalPlayer").length, 1);
  } finally {
    game.stop();
  }
});

Deno.test("a full Room refuses the seat: Player 2 leaves again with the roomFull toast", async () => {
  const { game, realtime, pads } = await roomGame(1);
  try {
    const toasts = game.world.resource("ui").toasts;
    tap(game, pads[1], SOUTH);
    await until(game, () => game.localPlayers.count === 1);
    assertEquals(realtime.receivedOf("AddLocalPlayer").length, 1);
    assertEquals(game.room.localPlayers.has(1), false);
    assertEquals(toasts.count, 1);
    game.step(90);
    assertEquals(realtime.receivedOf("AddLocalPlayer").length, 1, "no retry after a refusal");
  } finally {
    game.stop();
  }
});
