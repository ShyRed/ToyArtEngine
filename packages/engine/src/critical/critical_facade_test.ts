/**
 * `game.critical.preview` online (M12 contract §13.5, §14): a headless Game in a fake Room previews
 * the setting of the Room's Level; a World showing another Level (the editor opened it) is refused
 * with TAE9023 and sends nothing, while `null` still ends the Room Level's preview.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { defineLevel } from "@toyart/world";
import { createFakeServer } from "../../../net/src/testing/fake_server.ts";
import { createFakeRealtimeServer } from "../../../net/src/testing/fake_realtime_server.ts";
import { createGame } from "../create_game.ts";
import { testSetting } from "./critical_test_kit.ts";

const YARD = defineLevel({ name: "previewYard", entities: [] });
const ATTIC = defineLevel({ name: "previewAttic", entities: [] });

function withHealth(fetchFn: typeof fetch): typeof fetch {
  return (input, init) =>
    new URL(String(input)).pathname === "/healthz"
      ? Promise.resolve(Response.json({ status: "ok" }))
      : fetchFn(input, init);
}

async function until(condition: () => boolean, limit = 400): Promise<void> {
  for (let turn = 0; turn < limit && !condition(); turn++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert(condition(), "the condition never held");
}

Deno.test("preview targets the World's Level and is refused when the Room plays another", async () => {
  const http = createFakeServer();
  const realtime = createFakeRealtimeServer();
  const game = createGame({
    headless: true,
    serverUrl: http.url,
    account: { enabled: true },
    net: { fetch: withHealth(http.fetch), webSocket: realtime.webSocket },
    multiplayer: { mode: "auto" },
    levels: { previewYard: YARD, previewAttic: ATTIC },
    level: YARD,
  });
  try {
    await game.start();
    await until(() => game.room.info !== null);
    const roomLevel = game.room.info!.level;

    const answer = await game.critical.preview(testSetting());
    assertEquals(answer.ok, true);
    assertEquals(realtime.receivedOf("CriticalParams").map((p) => p.level), [roomLevel]);

    await game.loadLevel(ATTIC); // the editor opened another Level; the Room stays on the yard
    const error = await game.critical.preview(testSetting()).catch((e: unknown) => e);
    assert(isToyArtError(error, "TAE9023"), String(error));
    assertEquals(realtime.receivedOf("CriticalParams").length, 1, "nothing sent for the yard");

    await game.critical.preview(null); // ends the yard's preview whatever the World shows
    const sent = realtime.receivedOf("CriticalParams");
    assertEquals(sent.length, 2);
    assertEquals(sent[1].level, roomLevel);
    assertEquals(sent[1].recipe, null);
  } finally {
    game.stop();
  }
});
