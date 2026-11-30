/**
 * Invariant S2, client half (M06 contract §1, §13.1): access tokens travel only in the
 * `Authorization` header, refresh tokens only in the cookie, and neither reaches a URL, a request
 * body or browser storage. A full auth round trip against the fake server is searched for every
 * token it issued, and a source scan keeps storage APIs out of the client.
 */

import { assert, assertEquals } from "@std/assert";
import { createNetClient } from "./net_client.ts";
import { createFakeServer } from "./testing/fake_server.ts";

/** Every key and value of a Web Storage, or [] where it is unavailable. */
function storageTexts(storage: Storage | undefined): string[] {
  if (storage === undefined) return [];
  const texts: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key === null) continue;
    texts.push(key, storage.getItem(key) ?? "");
  }
  return texts;
}

Deno.test("S2: no issued token appears in a URL, a request body or Web Storage", async () => {
  const server = createFakeServer({ accessTokenLifetimeSeconds: 30 }); // proactive refreshes too
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  await client.auth.guest();
  await client.auth.upgrade({ username: "keeper", password: "wind-up-key-42" });
  await client.accountSettings.put('{"type":"settings","formatVersion":1}');
  await client.accountSettings.get();
  server.expireAccessTokens();
  await client.http.request("GET", "/api/account");
  await client.auth.logout();
  await client.auth.login({ username: "keeper", password: "wind-up-key-42" });
  const reloaded = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  await reloaded.auth.restore();
  await reloaded.auth.logout();

  const tokens = server.issuedTokens;
  assert(tokens.length >= 10, `the round trip issued tokens (${tokens.length})`);
  const globals = globalThis as { localStorage?: Storage; sessionStorage?: Storage };
  const stored = [...storageTexts(globals.localStorage), ...storageTexts(globals.sessionStorage)];
  for (const token of tokens) {
    for (const request of server.requests) {
      assert(!request.url.includes(token), `token in URL ${request.method} ${request.path}`);
      assert(!(request.body ?? "").includes(token), `token in the body of ${request.path}`);
      for (const [name, value] of Object.entries(request.headers)) {
        if (name === "authorization") continue;
        assert(!value.includes(token), `token in header ${name} of ${request.path}`);
      }
    }
    assert(!stored.some((text) => text.includes(token)), "token in Web Storage");
  }
  // The access token is sent as a Bearer header, never anywhere else.
  const authorized = server.requests.filter((request) => request.headers["authorization"]);
  assert(authorized.length > 0);
  for (const request of authorized) {
    assert(request.headers["authorization"].startsWith("Bearer "));
    assert(!request.path.startsWith("/api/auth/refresh"), "refresh needs no access token");
  }
});

Deno.test("S2: the client's source never touches storage, cookies or token query parameters", async () => {
  const folder = new URL("./", import.meta.url);
  const forbidden = [
    /\blocalStorage\b/,
    /\bsessionStorage\b/,
    /\bindexedDB\b/,
    /\bdocument\.cookie\b/,
    /\bcaches\b/,
    /[?&](access_?token|refresh_?token|token)=/i,
  ];
  const offenders: string[] = [];
  for await (const entry of Deno.readDir(folder)) {
    if (!entry.isFile || !entry.name.endsWith(".ts") || entry.name.endsWith("_test.ts")) continue;
    const source = await Deno.readTextFile(new URL(entry.name, folder));
    for (const pattern of forbidden) {
      if (pattern.test(source)) offenders.push(`${entry.name}: ${pattern}`);
    }
  }
  assertEquals(offenders, []);
});
