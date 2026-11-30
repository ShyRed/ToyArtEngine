import { assert, assertEquals, assertRejects } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createNetClient } from "./net_client.ts";
import { createFakeServer } from "./testing/fake_server.ts";

const SETTINGS = '{"type":"settings","formatVersion":1,"theme":"style"}';

Deno.test("accountSettings: null before the first put, the stored text afterwards", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  const account = await client.auth.guest();
  assertEquals(await client.accountSettings.get(), null);
  await client.accountSettings.put(SETTINGS);
  assertEquals(server.accountSettings(account.id), SETTINGS);
  assertEquals(JSON.parse((await client.accountSettings.get())!), JSON.parse(SETTINGS));
  const put = server.requestsTo("/api/account/settings").find((r) => r.method === "PUT")!;
  assertEquals(put.headers["content-type"], "application/json");
  assertEquals(put.keepalive, false);
});

Deno.test("accountSettings.put forwards keepalive (pagehide uploads)", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  await client.auth.guest();
  await client.accountSettings.put(SETTINGS, { keepalive: true });
  assert(server.requestsTo("/api/account/settings")[0].keepalive);
});

Deno.test("accountSettings needs a session (TAE8003) and reports rejected bodies (TAE8610)", async () => {
  const server = createFakeServer();
  const client = createNetClient({ serverUrl: server.url, fetch: server.fetch });
  assert(isToyArtError(await assertRejects(() => client.accountSettings.get()), "TAE8003"));
  assert(isToyArtError(await assertRejects(() => client.accountSettings.put(SETTINGS)), "TAE8003"));
  assertEquals(server.requests.length, 0, "nothing is sent while signed out");
  await client.auth.guest();
  const error = await assertRejects(() => client.accountSettings.put("[1, 2]"));
  assert(isToyArtError(error, "TAE8002"));
  assertEquals(error.details.code, "TAE8610");
});
