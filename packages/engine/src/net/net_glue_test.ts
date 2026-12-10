import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError, type World } from "@toyart/core";
import { type NetClient, netErrors } from "@toyart/net";
import { createFakeRealtimeClock, createFakeServer } from "@toyart/net/testing";
import { createGame } from "../create_game.ts";
import type { HeadlessGameOptions } from "../game_options.ts";
import type { SettingsStoreInternal } from "../settings/settings_store.ts";
import { createGameNetClient, installNetGlue } from "./net_glue.ts";
import { effectiveNetFragment } from "./realtime_glue.ts";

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

Deno.test("createGameNetClient: a headless Game's realtime clock seams time the HTTP session too", async () => {
  const server = createFakeServer();
  const clock = createFakeRealtimeClock();
  const client = createGameNetClient({
    headless: true,
    serverUrl: server.url,
    account: { enabled: true },
    net: { fetch: server.fetch, realtime: { wallClock: clock.wallClock, timers: clock.timers } },
  } as HeadlessGameOptions, "headless")!;
  await client.auth.guest({ displayName: "Tester" });
  assertEquals(clock.pendingTimers, 1, "the token refresh is on the fake clock (M24 §6.2)");
  client.dispose();
  assertEquals(clock.pendingTimers, 0);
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
  await game.loadAutomation();
  assertEquals(server.requests, []);
  await game.automation!.netAuth("guest");
  game.settings.update({ accessibility: { readableFont: true } });
  assertEquals(server.requestsTo("/api/account/settings"), []);
  assertEquals(game.automation!.net()?.pendingSettingsUpload, false);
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
  await game.loadAutomation();
  assertEquals(game.automation!.net()?.account, null);
  const guest = await game.automation!.netAuth("guest", { displayName: "Tester" });
  assertEquals(guest?.displayName, "Tester");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(server.requestsTo("/api/account/settings").length, 2, "GET then the upload");
  const upgraded = await game.automation!.netAuth("upgrade", {
    username: "keeper",
    password: "wind-up-key-42",
  });
  assertEquals(upgraded?.id, guest?.id);
  assertEquals(upgraded?.guest, false);
  assertEquals(server.requestsTo("/api/account/settings").length, 2, "no re-sync on upgrade");
  assertEquals(JSON.parse(JSON.stringify(game.automation!.net())).account.username, "keeper");
  assertEquals(await game.automation!.netAuth("logout"), null);
  assertEquals(game.net?.auth.account, null);
  game.stop();
});

Deno.test("netAuth rejects when game.net is null", async () => {
  const game = createGame({ headless: true });
  const automation = await game.loadAutomation();
  const error = await assertRejects(() => automation.netAuth("guest"));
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
  await game.loadAutomation();
  const account = await game.automation!.netAuth("guest");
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

/** A NetClient stand-in whose `auth.restore` and `auth.guest` record their calls. */
function spyNetClient(answer: () => Promise<null>) {
  const calls: string[] = [];
  const client = {
    serverUrl: "http://localhost:5080",
    auth: {
      account: null,
      onChange: () => () => {},
      restore: () => {
        calls.push("restore");
        return answer();
      },
      guest: (options?: unknown) => {
        calls.push(`guest ${JSON.stringify(options ?? {})}`);
        return answer();
      },
    },
    dispose: () => {},
  } as unknown as NetClient;
  return { client, calls };
}

/** Installs the glue on a throwaway world key (the glue only keys its registry by it). */
function spyGlue(
  answer: () => Promise<null>,
  account: { readonly restore?: boolean },
  startup: { readonly tabGuest?: boolean },
) {
  const spy = spyNetClient(answer);
  const glue = installNetGlue(
    {} as World,
    spy.client,
    {} as SettingsStoreInternal,
    { ...account, syncSettings: false },
    undefined,
    startup,
  );
  return { ...spy, glue };
}

Deno.test("#tab-guest: beginRestore signs in a non-persistent guest instead of the cookie restore", async () => {
  const { glue, calls } = spyGlue(() => Promise.resolve(null), {}, { tabGuest: true });
  glue.beginRestore();
  assertEquals(await glue.restoreOutcome(), "answered");
  assertEquals(calls, ['guest {"persistent":false}']);
  glue.dispose();
});

Deno.test("#tab-guest without a Game server (TAE8001) is unavailable", async () => {
  const unreachable = () =>
    Promise.reject(netErrors.serverUnavailable({ serverUrl: "x", reason: "y" }));
  const { glue, calls } = spyGlue(unreachable, {}, { tabGuest: true });
  glue.beginRestore();
  assertEquals(await glue.restoreOutcome(), "unavailable");
  assertEquals(calls, ['guest {"persistent":false}']);
  glue.dispose();
});

Deno.test("account.restore false: #tab-guest still signs in, without it the restore is skipped", async () => {
  const tab = spyGlue(() => Promise.resolve(null), { restore: false }, { tabGuest: true });
  tab.glue.beginRestore();
  assertEquals(await tab.glue.restoreOutcome(), "answered");
  assertEquals(tab.calls, ['guest {"persistent":false}']);
  tab.glue.dispose();
  const plain = spyGlue(() => Promise.resolve(null), { restore: false }, {});
  plain.glue.beginRestore();
  assertEquals(await plain.glue.restoreOutcome(), "skipped");
  assertEquals(plain.calls, []);
  plain.glue.dispose();
  const cookie = spyGlue(() => Promise.resolve(null), {}, {});
  cookie.glue.beginRestore();
  assertEquals(await cookie.glue.restoreOutcome(), "answered");
  assertEquals(cookie.calls, ["restore"]);
  cookie.glue.dispose();
});

Deno.test("effectiveNetFragment: a production build ignores #tab-guest but keeps #join=CODE", () => {
  assertEquals(effectiveNetFragment("#tab-guest&join=ab2c", true), {
    tabGuest: true,
    joinCode: "AB2C",
  });
  assertEquals(effectiveNetFragment("#tab-guest&join=ab2c", false), {
    tabGuest: false,
    joinCode: "AB2C",
  });
  assertEquals(effectiveNetFragment("", false), { tabGuest: false, joinCode: null });
});
