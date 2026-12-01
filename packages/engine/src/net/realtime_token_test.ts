/**
 * The realtime Access Token (M09 §11.3): the tracker reads sign-in answers and bearer headers, and
 * the Hello's token is refreshed through one authorized request when it expires within 60 s.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createNetClient } from "@toyart/net";
import { createFakeServer } from "../../../net/src/testing/fake_server.ts";
import {
  createAccessTokenTracker,
  realtimeAccessToken,
  TOKEN_REFRESH_MARGIN_MS,
} from "./realtime_token.ts";

Deno.test("the tracker records the token of a sign-in answer and of an authorized request", async () => {
  const server = createFakeServer();
  let time = 1000;
  const tracker = createAccessTokenTracker(server.fetch, () => time);
  const net = createNetClient({ serverUrl: server.url, fetch: tracker.fetch });
  assertEquals(tracker.token, null);
  await net.auth.guest();
  const signedIn = tracker.token;
  assertEquals(typeof signedIn, "string");
  assertEquals(tracker.expiresAt > time + TOKEN_REFRESH_MARGIN_MS, true);
  const token = realtimeAccessToken(net, tracker, () => time);
  assertEquals(await token(), signedIn, "a fresh token needs no request");
  const before = server.requests.length;
  time = tracker.expiresAt - 1000; // expires within the margin
  await token();
  assertEquals(server.requests.length > before, true, "one authorized request refreshed it");
  await net.auth.logout();
  assertEquals(await token(), null, "no Account, no token");
  net.dispose();
});
