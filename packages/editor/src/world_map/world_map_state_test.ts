/**
 * The World Map's server calls and actions (M13 §11.4, §16.2): the Chunk list is fetched from
 * GET /api/worlds/{worldId}/chunks and parsed, selected Chunks are upgraded through POST
 * …/upgrade and the outcome is reported, failures are reported as one line, teleports go to the
 * seam, and the server list needs a Game server, a signed-in Account and a Project.
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { fakeOpenWorldSeam } from "../open_world_test_support.ts";
import {
  parseServerChunks,
  parseUpgradeResult,
  worldChunksPath,
  type WorldMapHttp,
  worldMapHttp,
} from "./world_map_server.ts";
import {
  refreshServerChunks,
  teleportToChunk,
  toggleSelected,
  upgradeSelected,
  upgradeSummary,
  worldMapState,
} from "./world_map_state.ts";

const CHUNKS = [
  {
    chunk: { x: 0, z: 0 },
    state: "Active",
    revision: 1,
    lastEditSeq: 4,
    compactedThrough: 0,
    editOps: 4,
    generatorVersions: { terrain: 1, layout: 1 },
  },
  {
    chunk: { x: 9, z: -2 },
    state: 0,
    revision: 2,
    lastEditSeq: 0,
    compactedThrough: 0,
    editOps: 0,
    generatorVersions: {},
  },
];

/** A fake HTTP client answering the two routes and recording the requests. */
function fakeHttp(upgradeAnswer: unknown = { upgraded: 1, failed: 0, errors: [] }) {
  const requests: { method: string; path: string; json?: unknown }[] = [];
  const http: WorldMapHttp = {
    request<T>(method: "GET" | "POST", path: string, options?: { readonly json?: unknown }) {
      requests.push({
        method,
        path,
        ...(options?.json === undefined ? {} : { json: options.json }),
      });
      if (path.endsWith("/chunks")) return Promise.resolve({ body: CHUNKS as T });
      if (upgradeAnswer instanceof Error) return Promise.reject(upgradeAnswer);
      return Promise.resolve({ body: upgradeAnswer as T });
    },
  };
  return { http, requests };
}

Deno.test("the server's Chunk list is parsed from names or enum indices", () => {
  const chunks = parseServerChunks(CHUNKS);
  assertEquals(chunks.map((chunk) => [chunk.key, chunk.state, chunk.editOps]), [
    [{ x: 0, z: 0 }, "active", 4],
    [{ x: 9, z: -2 }, "evicted", 0],
  ]);
  assertEquals(chunks[0].generatorVersions, { terrain: 1, layout: 1 });
  assertThrows(() => parseServerChunks({}));
  assertThrows(() => parseServerChunks([{ chunk: { x: 0, z: 0 }, state: "melted" }]));
  assertEquals(parseUpgradeResult({ upgraded: 2, failed: 1, errors: ["(3, 4): TAE8960"] }), {
    upgraded: 2,
    failed: 1,
    errors: ["(3, 4): TAE8960"],
  });
  assertEquals(worldChunksPath("world/1"), "/api/worlds/world%2F1/chunks");
});

Deno.test("selected Chunks are upgraded, the outcome reported and the list reloaded", async () => {
  const state = worldMapState({});
  const { http, requests } = fakeHttp({ upgraded: 1, failed: 1, errors: ["(9, -2): TAE8960"] });
  await refreshServerChunks(state, http, "world-1");
  assertEquals(state.server.value.status, "ready");
  await upgradeSelected(state, http, "world-1"); // nothing selected: nothing sent
  toggleSelected(state, { x: 0, z: 0 });
  toggleSelected(state, { x: 9, z: -2 });
  toggleSelected(state, { x: 0, z: 0 });
  toggleSelected(state, { x: 0, z: 0 });
  assertEquals(state.selected.value, ["9,-2", "0,0"]);
  await upgradeSelected(state, http, "world-1");
  assertEquals(requests, [
    { method: "GET", path: "/api/worlds/world-1/chunks" },
    {
      method: "POST",
      path: "/api/worlds/world-1/upgrade",
      json: { chunks: [{ x: 9, z: -2 }, { x: 0, z: 0 }] },
    },
    { method: "GET", path: "/api/worlds/world-1/chunks" },
  ]);
  assertEquals(upgradeSummary(state.upgrade.value), "Upgraded 1 Chunk, 1 failed.");
  assertEquals(state.selected.value, []);
});

Deno.test("a failed upgrade is reported as one line and keeps the selection", async () => {
  const state = worldMapState({});
  const { http } = fakeHttp(new Error("TAE8002 Game server problem: 403\nWhy: ..."));
  toggleSelected(state, { x: 1, z: 1 });
  await upgradeSelected(state, http, "world-1");
  assertEquals(
    upgradeSummary(state.upgrade.value),
    "Upgrade failed: TAE8002 Game server problem: 403",
  );
  assertEquals(state.selected.value, ["1,1"]);
});

Deno.test("a click teleports through the seam; a refused teleport is shown", () => {
  const state = worldMapState({});
  const seam = fakeOpenWorldSeam({ height: () => 12 });
  teleportToChunk(state, seam, { x: 1, z: -1 });
  assertEquals(seam.teleports, [{ x: 96, y: 14, z: -32 }]);
  seam.teleport = () => {
    throw new Error("TAE9026 Teleport outside the Game World bounds: (1000, 0)");
  };
  teleportToChunk(state, seam, { x: 99, z: 0 });
  assert(state.teleportError.value?.startsWith("TAE9026"));
});

Deno.test("the server list needs a Game server, an Account and a Project", () => {
  const { http } = fakeHttp();
  const signedIn = { http, auth: { account: { id: "a" } } };
  assertEquals(worldMapHttp({ net: signedIn, projectId: "demo" }), http);
  assertEquals(worldMapHttp({ net: signedIn, projectId: null }), null);
  assertEquals(worldMapHttp({ net: { http, auth: { account: null } }, projectId: "demo" }), null);
  assertEquals(worldMapHttp({ net: null, projectId: "demo" }), null);
});
