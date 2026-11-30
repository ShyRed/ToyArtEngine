import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { createFakeServer } from "../../../net/src/testing/fake_server.ts";
import { createGame } from "../create_game.ts";
import { createGameNetClient } from "./net_glue.ts";

Deno.test("createGameNetClient: browser on by default, headless only on request", () => {
  // Deno has no page origin: a default browser client cannot exist and is null, not TAE8006.
  assertEquals(createGameNetClient({}, "browser"), null);
  assertEquals(createGameNetClient({ serverUrl: "http://localhost:5080" }, "headless"), null);
  assertEquals(createGameNetClient({ account: { enabled: false } }, "browser"), null);
  const browser = createGameNetClient({ serverUrl: "http://localhost:5080/" }, "browser");
  assertEquals(browser?.serverUrl, "http://localhost:5080");
  const headless = createGameNetClient(
    { serverUrl: "http://localhost:5080", account: { enabled: true } },
    "headless",
  );
  assertEquals(headless?.serverUrl, "http://localhost:5080");
});

Deno.test("createGameNetClient: an explicit request without a usable URL throws TAE8006", () => {
  for (
    const options of [
      { account: { enabled: true } },
      { serverUrl: "/relative" },
      { serverUrl: "ws://localhost:5080", account: { enabled: true } },
    ]
  ) {
    const error = assertThrows(() => createGameNetClient(options, "browser"));
    assert(isToyArtError(error, "TAE8006"), JSON.stringify(options));
  }
  const error = assertThrows(() => createGame({ headless: true, account: { enabled: true } }));
  assert(isToyArtError(error, "TAE8006"));
});

Deno.test("account.restore false sends nothing in start(); syncSettings false never uploads", async () => {
  const server = createFakeServer();
  const game = createGame({
    headless: true,
    serverUrl: server.url,
    account: { enabled: true, restore: false, syncSettings: false },
    net: { fetch: server.fetch },
  });
  await game.start();
  assertEquals(server.requests, []);
  await game.automation.netAuth("guest");
  game.settings.update({ accessibility: { readableFont: true } });
  assertEquals(server.requestsTo("/api/account/settings"), []);
  assertEquals(game.automation.net()?.pendingSettingsUpload, false);
  game.stop();
});

Deno.test("netAuth drives guest, upgrade and logout; upgrade keeps the Account and its settings", async () => {
  const server = createFakeServer();
  const game = createGame({
    headless: true,
    serverUrl: server.url,
    account: { enabled: true },
    net: { fetch: server.fetch },
  });
  await game.start();
  assertEquals(game.automation.net()?.account, null);
  const guest = await game.automation.netAuth("guest", { displayName: "Tester" });
  assertEquals(guest?.displayName, "Tester");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(server.requestsTo("/api/account/settings").length, 2, "GET then the upload");
  const upgraded = await game.automation.netAuth("upgrade", {
    username: "keeper",
    password: "wind-up-key-42",
  });
  assertEquals(upgraded?.id, guest?.id);
  assertEquals(upgraded?.guest, false);
  assertEquals(server.requestsTo("/api/account/settings").length, 2, "no re-sync on upgrade");
  assertEquals(JSON.parse(JSON.stringify(game.automation.net())).account.username, "keeper");
  assertEquals(await game.automation.netAuth("logout"), null);
  assertEquals(game.net?.auth.account, null);
  game.stop();
});

Deno.test("netAuth rejects when game.net is null", async () => {
  const game = createGame({ headless: true });
  const error = await assertRejects(() => game.automation.netAuth("guest"));
  assert(isToyArtError(error, "TAE8001"));
  game.stop();
});

Deno.test("stop() sends a pending upload with keepalive and keeps the session", async () => {
  const server = createFakeServer();
  const game = createGame({
    headless: true,
    serverUrl: server.url,
    account: { enabled: true },
    net: { fetch: server.fetch },
  });
  await game.start();
  const account = await game.automation.netAuth("guest");
  await new Promise((resolve) => setTimeout(resolve, 0));
  game.settings.update({ accessibility: { cameraShake: 0.5 } });
  game.stop();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const puts = server.requestsTo("/api/account/settings").filter((r) => r.method === "PUT");
  assertEquals(puts.length, 2, "the sign-in upload and the pending change");
  assert(puts[1].keepalive);
  assertEquals(JSON.parse(server.accountSettings(account!.id)!).accessibility.cameraShake, 0.5);
  assertEquals(server.requestsTo("/api/auth/logout"), []);
});
