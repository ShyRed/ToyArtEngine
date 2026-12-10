/**
 * M24 §2.2, §2.3: `@toyart/net/testing` is the public door to the net test fakes, the fakes carry
 * its marker (so `check:bundle` finds them in a chunk), and the fake realtime server drops one
 * Player's connection for a resume.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  createFakeRealtimeClock,
  createFakeRealtimeRig,
  createFakeRealtimeServer,
  createFakeServer,
  NET_TESTING_MARKER,
} from "@toyart/net/testing";

Deno.test("the fakes carry NET_TESTING_MARKER as their string tag", () => {
  for (
    const fake of [createFakeRealtimeServer(), createFakeServer(), createFakeRealtimeClock()]
  ) {
    assertEquals(String(fake), `[object ${NET_TESTING_MARKER}]`);
  }
});

Deno.test("drop(playerId) closes only that Player's connection, which then resumes", async () => {
  const rig = createFakeRealtimeRig();
  const a = await rig.connected();
  const b = await rig.connected();
  await a.quickJoin("level.drop");
  await b.quickJoin("level.drop");
  const playerA = a.welcome!.playerId;
  rig.server.drop(playerA);
  await rig.clock.advance(0);
  assertEquals(a.status, "reconnecting");
  assertEquals(b.status, "connected");
  await rig.clock.advance(1_000); // the first reconnect delay
  assertEquals(a.status, "connected");
  assertEquals(a.welcome!.playerId, playerA, "resumed as the same Player");
  assert(a.welcome!.resumed);
  a.close();
  b.close();
  await rig.clock.advance(0);
});
