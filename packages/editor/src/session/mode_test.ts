/**
 * Finding the Edit State's document (M08 §4.1, E9): signed out, the editor asks no Game server and
 * edits the Asset registry's document; signed in, it fetches the document with its revision; when
 * no Game server answers (TAE8001, Vite alone) it falls back to the registry and marks the host,
 * so Save reports TAE9606.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { ToyArtError } from "@toyart/core";
import { createGame } from "@toyart/engine";
import type { LevelDocument } from "@toyart/world";
import { memoryAssets } from "../../../world/src/test_support.ts";
import { testHost } from "../editor_test_support.ts";
import type { EditorHost } from "../host.ts";
import { gameServerUnavailable, loadBaseDocument } from "./mode.ts";

const LEVEL: LevelDocument = {
  type: "level",
  formatVersion: 4,
  id: "level.yard",
  name: "yard",
  componentVersions: {},
  entities: [],
};

/** A net client stand-in: `account` signed in or not, `get` answering or throwing. */
function fakeNet(account: unknown, get: (id: string) => Promise<unknown>) {
  const requested: string[] = [];
  const net = {
    auth: { account },
    projectDocuments: () => ({
      get: (id: string) => {
        requested.push(id);
        return get(id);
      },
    }),
  };
  return { net: net as unknown as EditorHost["net"], requested };
}

async function withGame(run: (game: Awaited<ReturnType<typeof started>>) => Promise<void>) {
  const game = await started();
  try {
    await run(game);
  } finally {
    game.stop();
  }
}

async function started() {
  const game = createGame({
    headless: true,
    assets: await memoryAssets([LEVEL as unknown as Record<string, unknown>]),
  });
  await game.start();
  return game;
}

Deno.test("signed out: no request; the registry's document without a revision", async () => {
  await withGame(async (game) => {
    const { net, requested } = fakeNet(null, () => Promise.resolve(null));
    const host = testHost(game, { net, projectId: "sandbox" });
    const loaded = await loadBaseDocument(host, "level.yard");
    assertEquals([loaded?.document.id, loaded?.revision], ["level.yard", null]);
    assertEquals(requested, []);
    assertEquals(gameServerUnavailable(host), false);
  });
});

Deno.test("signed in: the server's document and revision", async () => {
  await withGame(async (game) => {
    const text = JSON.stringify({ ...LEVEL, name: "served" });
    const { net } = fakeNet({ id: "a" }, () => Promise.resolve({ revision: "r7", text }));
    const host = testHost(game, { net, projectId: "sandbox" });
    const loaded = await loadBaseDocument(host, "level.yard");
    assertEquals([loaded?.document.name, loaded?.revision], ["served", "r7"]);
  });
});

Deno.test("no Game server answers (TAE8001): registry fallback, host marked offline", async () => {
  await withGame(async (game) => {
    const unavailable = new ToyArtError({
      code: "TAE8001",
      title: "Server unavailable",
      what: "GET answered 404 without a problem body.",
      why: "",
      fix: "",
    });
    const { net, requested } = fakeNet({ id: "a" }, () => Promise.reject(unavailable));
    const host = testHost(game, { net, projectId: "sandbox" });
    const loaded = await loadBaseDocument(host, "level.yard");
    assertEquals([loaded?.document.id, loaded?.revision], ["level.yard", null]);
    assertEquals(gameServerUnavailable(host), true);
    await loadBaseDocument(host, "level.yard");
    assertEquals(requested, ["level.yard"], "an offline host is not asked again");
  });
});
