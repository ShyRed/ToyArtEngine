import { assertEquals, assertRejects, assertThrows } from "@std/assert";
import {
  ADMIN_KEY_HEADER,
  createSoakAdminApi,
  parseProcessMemory,
  parseRoomDetail,
  type SoakAdminApi,
  SoakSampler,
} from "./soak_sampler.ts";

const STATS = { meanMs: 1.5, p95Ms: 3, maxMs: 7 };

/** A `GET /api/admin/rooms/{id}` answer of an M18 server. */
function roomDetail(overrides: Record<string, unknown> = {}) {
  return {
    roomId: "rabc",
    kind: "openWorld",
    level: "level.open-world",
    isPrivate: false,
    joinCode: "ABCD",
    players: [{ playerId: 1 }, { playerId: 2 }],
    maxPlayers: 64,
    createdAt: "2026-12-07T10:00:00Z",
    responding: true,
    tickProfile: { messages: STATS, snapshots: { meanMs: 0.5, p95Ms: 1, maxMs: 2 } },
    tick: STATS,
    ...overrides,
  };
}

const STATUS = {
  engineVersion: "0.1.0",
  process: { workingSetBytes: 300_000_000, gcHeapBytes: 40_000_000, gcCollections: 12 },
};

Deno.test("the Admin API client sends the key and parses status, rooms and the Room detail", async () => {
  const seen: { url: string; key: string | null; method: string }[] = [];
  const fetchImpl: typeof fetch = (input, init) => {
    const url = String(input);
    seen.push({
      url,
      key: new Headers(init?.headers).get(ADMIN_KEY_HEADER),
      method: init?.method ?? "GET",
    });
    const body = url.endsWith("/api/admin/status")
      ? STATUS
      : url.endsWith("/api/admin/gc")
      ? { ...STATUS.process, gcHeapBytes: 20_000_000 }
      : url.endsWith("/api/admin/rooms")
      ? { rooms: [{ roomId: "rabc", kind: "openWorld", level: "level.open-world", players: 2 }] }
      : roomDetail();
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  };
  const api = createSoakAdminApi("http://127.0.0.1:5080", "secret-key", fetchImpl);

  assertEquals(await api.status(), STATUS.process);
  assertEquals(await api.rooms(), [{
    roomId: "rabc",
    kind: "openWorld",
    level: "level.open-world",
    players: 2,
  }]);
  const room = await api.room("rabc");
  assertEquals(room.players, 2);
  assertEquals(room.tick, STATS);
  assertEquals(room.tickProfile?.snapshots.maxMs, 2);
  assertEquals((await api.collect()).gcHeapBytes, 20_000_000);
  assertEquals(seen.map((entry) => entry.key), [
    "secret-key",
    "secret-key",
    "secret-key",
    "secret-key",
  ]);
  assertEquals(seen[2].url, "http://127.0.0.1:5080/api/admin/rooms/rabc");
  assertEquals(seen[3], {
    url: "http://127.0.0.1:5080/api/admin/gc",
    key: "secret-key",
    method: "POST",
  });
});

Deno.test("a refused Admin API request rejects with its status", async () => {
  const api = createSoakAdminApi(
    "http://127.0.0.1:5080",
    "wrong",
    () => Promise.resolve(new Response('{"code":"TAE8511"}', { status: 401 })),
  );
  await assertRejects(() => api.status(), Error, "401");
});

Deno.test("answers without the M18 fields are rejected naming the field", () => {
  assertThrows(
    () => parseProcessMemory({ engineVersion: "0.1.0" }),
    Error,
    "status has no process",
  );
  assertThrows(
    () =>
      parseProcessMemory({ process: { workingSetBytes: 1, gcHeapBytes: "x", gcCollections: 0 } }),
    Error,
    "status.process.gcHeapBytes is not a number",
  );
  const { tick: _tick, ...withoutTick } = roomDetail();
  assertThrows(() => parseRoomDetail(withoutTick), Error, "room detail has no tick");
});

Deno.test("an unanswered Room has no tick and no profile", () => {
  const room = parseRoomDetail(
    roomDetail({ responding: false, players: [], tick: null, tickProfile: null }),
  );
  assertEquals(room.responding, false);
  assertEquals(room.tick, null);
  assertEquals(room.tickProfile, null);
});

Deno.test("a sample holds the Room's tick, the process memory and every bot's bytes", async () => {
  const api: SoakAdminApi = {
    status: () => Promise.resolve(STATUS.process),
    collect: () => Promise.resolve(STATUS.process),
    rooms: () => Promise.resolve([]),
    room: (roomId) => Promise.resolve(parseRoomDetail(roomDetail({ roomId }))),
  };
  let bytes = [100, 200];
  let elapsed = 10;
  const sampler = new SoakSampler({
    api,
    roomId: "rxyz",
    botBytes: () => bytes,
    elapsedS: () => elapsed,
  });

  const first = await sampler.sample();
  bytes = [300, 500];
  elapsed = 20;
  await sampler.sample();

  assertEquals(first, {
    atS: 10,
    tick: STATS,
    tickProfile: { messages: STATS, snapshots: { meanMs: 0.5, p95Ms: 1, maxMs: 2 } },
    players: 2,
    process: STATUS.process,
    botBytes: [100, 200],
  });
  assertEquals(sampler.samples.map((sample) => sample.botBytes), [[100, 200], [300, 500]]);
  assertEquals(sampler.samples.map((sample) => sample.atS), [10, 20]);
});

Deno.test("timed sampling records failures instead of throwing and stops cleanly", async () => {
  let calls = 0;
  const api: SoakAdminApi = {
    status: () => Promise.resolve(STATUS.process),
    collect: () => Promise.resolve(STATUS.process),
    rooms: () => Promise.resolve([]),
    room: () => {
      calls++;
      return calls === 1
        ? Promise.reject(new Error("the Room did not answer"))
        : Promise.resolve(parseRoomDetail(roomDetail()));
    },
  };
  const sampler = new SoakSampler({ api, roomId: "rabc", botBytes: () => [], elapsedS: () => 0 });
  sampler.start(5);
  while (calls < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  await sampler.stop();
  assertEquals(sampler.errors, ["the Room did not answer"]);
  assertEquals(sampler.samples.length >= 1, true);
});
