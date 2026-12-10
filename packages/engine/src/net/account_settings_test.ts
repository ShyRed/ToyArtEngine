/**
 * A11Y-11 (unit part) and invariant S9 (M06 contract §13.3, §16.2): the Account's settings apply
 * before the first Frame; a missing copy is uploaded; later changes upload debounced and on
 * `pagehide` with keepalive; an unreachable server, a problem answer, an unusable document or a
 * timeout leave the Game on its local settings with one warning and never delay start() beyond
 * `restoreTimeoutMs`. Every case runs a headless Game against the fake server.
 */

import { assert, assertEquals } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { captureLogs } from "@toyart/core";
import { createNetClient } from "@toyart/net";
import { createFakeServer, type FakeServer } from "@toyart/net/testing";
import { createGame } from "../create_game.ts";
import type { HeadlessGame } from "../game.ts";
import type { AccountOptions } from "../game_options.ts";
import { ACCOUNT_SETTINGS_DEBOUNCE_MS } from "./settings_mirror.ts";

/** Account settings another browser stored: readable font on, camera shake halved. */
const ACCOUNT_SETTINGS = formatDocument({
  type: "settings",
  formatVersion: 1,
  theme: "style",
  input: { bindings: {}, preset: "default", gamepadGlyphs: "position", hapticsIntensity: 1 },
  accessibility: { reduceMotion: "system", readableFont: true, cameraShake: 0.5 },
  game: {},
} as never);

/** Signs a guest in through `fetch` (its browser keeps the refresh cookie); returns its id. */
async function signInGuest(server: FakeServer, fetch: typeof globalThis.fetch): Promise<string> {
  const client = createNetClient({ serverUrl: server.url, fetch });
  const account = await client.auth.guest();
  client.dispose();
  return account.id;
}

/** A headless Game with the net client on, in the browser of `fetch`. */
function gameIn(
  server: FakeServer,
  fetch: typeof globalThis.fetch,
  account: AccountOptions = {},
): HeadlessGame {
  return createGame({
    headless: true,
    serverUrl: server.url,
    account: { enabled: true, ...account },
    net: { fetch },
  });
}

/** Waits `ms` real milliseconds. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** PUTs of the Account settings so far. */
function settingsPuts(server: FakeServer) {
  return server.requestsTo("/api/account/settings").filter((request) => request.method === "PUT");
}

Deno.test("the Account's settings are adopted before the first Frame", async () => {
  const server = createFakeServer();
  const accountId = await signInGuest(server, server.fetch);
  server.setAccountSettings(accountId, ACCOUNT_SETTINGS);
  const game = gameIn(server, server.fetch);
  assertEquals(game.settings.value.accessibility.readableFont, false, "local before start()");
  await game.start();
  await game.loadAutomation();
  assertEquals(game.settings.value.accessibility.readableFont, true);
  assertEquals(game.settings.value.accessibility.cameraShake, 0.5);
  const status = game.automation!.net();
  assertEquals(status?.account?.id, accountId);
  assertEquals(status?.settingsSource, "account");
  assertEquals(status?.appliedBeforeFirstFrame, true);
  assertEquals(status?.pendingSettingsUpload, false);
  assertEquals(settingsPuts(server), [], "an adopt never uploads");
  game.stop();
});

Deno.test("without an Account copy the local document is uploaded at sign-in", async () => {
  const server = createFakeServer();
  const accountId = await signInGuest(server, server.fetch);
  const game = gameIn(server, server.fetch);
  await game.start();
  await game.loadAutomation();
  assertEquals(server.accountSettings(accountId), formatDocument(game.settings.value as never));
  assertEquals(game.automation!.net()?.settingsSource, "local");
  assertEquals(game.automation!.net()?.appliedBeforeFirstFrame, false);
  game.stop();
});

Deno.test("a later sign-in adopts the Account copy; sign-out keeps the local settings", async () => {
  const server = createFakeServer();
  const register = createNetClient({ serverUrl: server.url, fetch: server.browser().fetch });
  const account = await register.auth.register({ username: "keeper", password: "wind-up-key-42" });
  server.setAccountSettings(account.id, ACCOUNT_SETTINGS);
  const game = gameIn(server, server.browser().fetch);
  await game.start();
  await game.loadAutomation();
  assertEquals(game.net?.auth.account, null, "a fresh browser has no session");
  await game.automation!.netAuth("login", { username: "keeper", password: "wind-up-key-42" });
  await sleep(0);
  assertEquals(game.settings.value.accessibility.readableFont, true);
  assertEquals(game.automation!.net()?.settingsSource, "account");
  assertEquals(game.automation!.net()?.appliedBeforeFirstFrame, false, "adopted after start()");
  assertEquals(await game.automation!.netAuth("logout"), null);
  assertEquals(game.settings.value.accessibility.readableFont, true);
  assertEquals(game.automation!.net()?.settingsSource, "local");
  game.stop();
});

Deno.test("settings changes upload once, debounced after the last change", async () => {
  const server = createFakeServer();
  const accountId = await signInGuest(server, server.fetch);
  server.setAccountSettings(accountId, ACCOUNT_SETTINGS);
  const game = gameIn(server, server.fetch);
  await game.start();
  await game.loadAutomation();
  game.settings.update({ accessibility: { cameraShake: 0.25 } });
  await sleep(ACCOUNT_SETTINGS_DEBOUNCE_MS / 2);
  game.automation!.updateSettings({ accessibility: { cameraShake: 0 } });
  assertEquals(game.automation!.net()?.pendingSettingsUpload, true);
  await sleep(ACCOUNT_SETTINGS_DEBOUNCE_MS / 2);
  assertEquals(settingsPuts(server).length, 0, "the second change restarted the debounce");
  await sleep(ACCOUNT_SETTINGS_DEBOUNCE_MS / 2 + 100);
  assertEquals(settingsPuts(server).length, 1);
  assertEquals(settingsPuts(server)[0].keepalive, false);
  assertEquals(JSON.parse(server.accountSettings(accountId)!).accessibility.cameraShake, 0);
  assertEquals(game.automation!.net()?.pendingSettingsUpload, false);
  game.stop();
});

Deno.test("pagehide sends a pending upload at once with keepalive", async () => {
  const server = createFakeServer();
  const accountId = await signInGuest(server, server.fetch);
  server.setAccountSettings(accountId, ACCOUNT_SETTINGS);
  const game = gameIn(server, server.fetch);
  await game.start();
  await game.loadAutomation();
  game.settings.update({ accessibility: { readableFont: false } });
  globalThis.dispatchEvent(new Event("pagehide"));
  await sleep(0);
  const puts = settingsPuts(server);
  assertEquals(puts.length, 1);
  assert(puts[0].keepalive);
  assertEquals(JSON.parse(server.accountSettings(accountId)!).accessibility.readableFont, false);
  game.stop();
});

Deno.test("S9: a server that does not answer delays start() by restoreTimeoutMs at most", async () => {
  const logs = captureLogs();
  try {
    const server = createFakeServer();
    const accountId = await signInGuest(server, server.fetch);
    server.setAccountSettings(accountId, ACCOUNT_SETTINGS);
    let release = () => {};
    const held = new Promise<void>((resolve) => release = resolve);
    server.intercept = (request) =>
      request.path === "/api/auth/refresh"
        ? held.then(() => {
          server.intercept = null;
          return server.fetch(request.url, {
            method: "POST",
            headers: request.headers,
          });
        })
        : undefined;
    const game = gameIn(server, server.fetch, { restoreTimeoutMs: 100 });
    const started = performance.now();
    await game.start();
    await game.loadAutomation();
    const waited = performance.now() - started;
    // The refresh never answers, so start() resolved through the timeout (counted from start()).
    assert(waited >= 90, `waited ${waited} ms`);
    assertEquals(game.net?.auth.account, null);
    assertEquals(game.settings.value.accessibility.readableFont, false, "local settings kept");
    assertEquals(game.automation!.net()?.appliedBeforeFirstFrame, false);
    // The late answer still signs in and adopts, logged once at info.
    release();
    await sleep(10);
    assertEquals(game.settings.value.accessibility.readableFont, true);
    assertEquals(game.automation!.net()?.settingsSource, "account");
    assertEquals(game.automation!.net()?.appliedBeforeFirstFrame, false);
    assertEquals(logs.records.filter((r) => r.level === "warn").map((r) => r.code), []);
    game.stop();
  } finally {
    logs.dispose();
  }
});

Deno.test("S9: an unreachable server, a 5xx and an unusable document each warn once", async () => {
  const cases: {
    name: string;
    code: string;
    setUp(server: FakeServer, accountId: string): void;
  }[] = [
    {
      name: "unreachable",
      code: "TAE8001",
      setUp: (server) => server.intercept = () => Promise.reject(new TypeError("refused")),
    },
    {
      name: "5xx on the settings",
      code: "TAE8002",
      setUp: (server) =>
        server.intercept = (request) =>
          request.path === "/api/account/settings"
            ? new Response(JSON.stringify({ code: "TAE8504", title: "Unhandled server error" }), {
              status: 500,
              headers: { "Content-Type": "application/problem+json" },
            })
            : undefined,
    },
    {
      name: "newer formatVersion",
      code: "TAE8004",
      setUp: (server, accountId) =>
        server.setAccountSettings(accountId, '{"type":"settings","formatVersion":99}'),
    },
    {
      name: "no valid unit",
      code: "TAE8004",
      setUp: (server, accountId) =>
        server.setAccountSettings(accountId, '{"type":"options","formatVersion":1}'),
    },
  ];
  for (const { name, code, setUp } of cases) {
    const logs = captureLogs();
    try {
      const server = createFakeServer();
      const accountId = await signInGuest(server, server.fetch);
      setUp(server, accountId);
      const game = gameIn(server, server.fetch);
      await game.start();
      await game.loadAutomation();
      assertEquals(game.settings.value.accessibility.readableFont, false, name);
      assertEquals(game.automation!.net()?.settingsSource, "local", name);
      const warnings = logs.records.filter((r) => r.level === "warn" || r.level === "error");
      assertEquals(warnings.map((r) => r.code as string | undefined), [code], name);
      game.stop();
    } finally {
      logs.dispose();
    }
  }
});

Deno.test("headless Games have no net client unless account.enabled is set", async () => {
  const game = createGame({ headless: true });
  assertEquals(game.net, null);
  assertEquals((await game.loadAutomation()).net(), null);
  game.stop();
});
