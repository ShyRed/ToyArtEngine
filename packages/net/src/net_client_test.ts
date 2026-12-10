import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { captureLogs, isToyArtError } from "@toyart/core";
import { createNetClient, resolveServerUrl } from "./net_client.ts";
import type { AccountInfo } from "./net_types.ts";
import { createFakeServer } from "./testing/fake_server.ts";
import { createFakeRealtimeClock } from "./testing/fake_realtime_clock.ts";

Deno.test("the clock option times the session: token expiry and refresh on that clock (M24 §6.2)", async () => {
  const server = createFakeServer();
  const clock = createFakeRealtimeClock();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch, clock });
  await client.auth.guest({ displayName: "Tester" });
  assertEquals(clock.pendingTimers, 1, "the background refresh is on the injected timers");
  assertEquals(server.requestsTo("/api/auth/refresh").length, 0);
  await clock.advance(clock.pendingDelays()[0]);
  assertEquals(server.requestsTo("/api/auth/refresh").length, 1, "refreshed on the clock");
  client.dispose();
  assertEquals(clock.pendingTimers, 0, "dispose clears the refresh timer");
});

Deno.test("resolveServerUrl keeps absolute http(s) origins without a trailing slash", () => {
  assertEquals(resolveServerUrl("http://localhost:5080/"), "http://localhost:5080");
  assertEquals(resolveServerUrl("https://game.example"), "https://game.example");
});

Deno.test("resolveServerUrl throws TAE8006 for relative, non-http and missing URLs", () => {
  for (const url of ["/api", "ftp://example.com", "not a url"]) {
    const error = assertThrows(() => resolveServerUrl(url));
    assert(isToyArtError(error, "TAE8006"), url);
  }
  // Deno has no page origin.
  const error = assertThrows(() => resolveServerUrl(undefined));
  assert(isToyArtError(error, "TAE8006"));
  assert(isToyArtError(assertThrows(() => createNetClient()), "TAE8006"));
});

Deno.test("guest sign-in sets the Account, bumps version and notifies listeners", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  const seen: (AccountInfo | null)[] = [];
  client.auth.onChange((account) => seen.push(account));
  assertEquals(client.auth.account, null);
  const account = await client.auth.guest({ displayName: "Tester" });
  assertEquals(account.displayName, "Tester");
  assert(account.guest);
  assertEquals(account.username, null);
  assertEquals(client.auth.account, account);
  assertEquals(client.auth.version, 1);
  assertEquals(seen, [account]);
  const me = await client.http.request<{ id: string }>("GET", "/api/account");
  assertEquals(me.body?.id, account.id);
  client.dispose();
});

Deno.test("register, logout and login reach the same Account; logout revokes the cookie", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  const registered = await client.auth.register({
    username: "Toymaker",
    password: "wind-up-key-42",
  });
  assertEquals(registered.username, "toymaker");
  assertEquals(registered.guest, false);
  await client.auth.logout();
  assertEquals(client.auth.account, null);
  assertEquals(await client.auth.restore(), null, "logout cleared the refresh cookie");
  const loggedIn = await client.auth.login({ username: "toymaker", password: "wind-up-key-42" });
  assertEquals(loggedIn.id, registered.id);
  const logout = server.requestsTo("/api/auth/logout")[0];
  assertEquals(logout.headers["x-toyart-csrf"], "1");
});

Deno.test("login with a wrong password rejects with TAE8002 carrying TAE8601", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  await client.auth.register({ username: "toymaker", password: "wind-up-key-42" });
  await client.auth.logout();
  const error = await assertRejects(() =>
    client.auth.login({ username: "toymaker", password: "nope-nope-nope" })
  );
  assert(isToyArtError(error, "TAE8002"));
  assertEquals(error.details.code, "TAE8601");
  assertEquals(error.details.status, 401);
  assertEquals(client.auth.account, null);
});

Deno.test("restore signs in through the refresh cookie of the same browser only", async () => {
  const server = createFakeServer();
  const first = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  const guest = await first.auth.guest();
  // A reload: a new client in the same browser (same cookie jar).
  const reloaded = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  const restored = await reloaded.auth.restore();
  assertEquals(restored?.id, guest.id);
  assertEquals(reloaded.auth.version, 1);
  // Another browser has no cookie: no session, no throw.
  const other = createNetClient({ serverUrl: server.url, fetch: server.browser().fetch });
  assertEquals(await other.auth.restore(), null);
  assertEquals(other.auth.version, 0);
});

Deno.test("upgrade keeps the Account id; it needs a signed-in guest", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  const signedOut = await assertRejects(() =>
    client.auth.upgrade({ username: "keeper", password: "wind-up-key-42" })
  );
  assert(isToyArtError(signedOut, "TAE8003"));
  const guest = await client.auth.guest();
  const upgraded = await client.auth.upgrade({ username: "keeper", password: "wind-up-key-42" });
  assertEquals(upgraded.id, guest.id);
  assertEquals(upgraded.username, "keeper");
  assertEquals(client.auth.version, 2);
  const again = await assertRejects(() =>
    client.auth.upgrade({ username: "keeper2", password: "wind-up-key-42" })
  );
  assert(isToyArtError(again, "TAE8002"));
  assertEquals(again.details.code, "TAE8609");
});

Deno.test("logout resolves offline and still forgets the session", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  await client.auth.guest();
  server.intercept = () => Promise.reject(new TypeError("offline"));
  await client.auth.logout();
  assertEquals(client.auth.account, null);
});

Deno.test("restore without a refresh cookie is a quiet 204: null, no warning", async () => {
  const logs = captureLogs();
  try {
    const server = createFakeServer();
    const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
    assertEquals(await client.auth.restore(), null);
    assertEquals(client.auth.account, null);
    assertEquals(
      logs.records.filter((record) => record.level === "warn" || record.level === "error"),
      [],
    );
    assertEquals(server.requestsTo("/api/auth/refresh").length, 1);
  } finally {
    logs.dispose();
  }
});

Deno.test("an unreachable server rejects sign-ins with TAE8001", async () => {
  const logs = captureLogs();
  try {
    const client = createNetClient({
      serverUrl: "http://localhost:5999",
      fetch: createFakeServer().fetch, // the fake lives on :5080, so :5999 is offline
    });
    const error = await assertRejects(() => client.auth.guest());
    assert(isToyArtError(error, "TAE8001"));
    assert(isToyArtError(await assertRejects(() => client.auth.restore()), "TAE8001"));
  } finally {
    logs.dispose();
  }
});
