/**
 * M12 §11.2 over the real client and the fake server: `CriticalData` lands in `client.critical`
 * (decoded), stale revisions and other Levels are dropped, `CriticalUnavailable` records a failure,
 * the store clears on Level change and Room leave, Game tags decode with registered descriptors
 * (unknown: kept with `data: undefined`), undecodable payloads are not applied (TAE8119), and
 * `sendCriticalParams` resolves on its result or rejects with TAE8120.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { findOutput, isToyArtError } from "@toyart/core";
import { defineCriticalData } from "../game/descriptors.ts";
import { TerrainDataDescriptor } from "../generated/protocol.g.ts";
import { createFakeRealtimeRig } from "../testing/fake_realtime_rig.ts";
import { criticalOutput, encodeTerrainData } from "./critical_encode.ts";
import { realtimeErrors } from "../realtime/realtime_errors.ts";
import { CRITICAL_PARAMS_TIMEOUT_MS } from "./realtime_critical.ts";

const FLAT = encodeTerrainData({ samples: 2, heights: [1, 1, 1, 1] });
const SLOPE = encodeTerrainData({ samples: 2, heights: [0, 2, 0, 2] });

/** Resolves once `promise` rejected with `code`. */
async function rejectsWith(promise: Promise<unknown>, code: "TAE8120"): Promise<void> {
  const error = await promise.then(() => null, (reason: unknown) => reason);
  assert(isToyArtError(error, code), String(error));
}

async function joined(rig: ReturnType<typeof createFakeRealtimeRig>, level = "level.yard") {
  const client = await rig.connected();
  const joining = client.quickJoin(level);
  await rig.clock.advance(0);
  await joining;
  return client;
}

Deno.test("CriticalData is decoded into client.critical; stale revisions are dropped", async () => {
  const rig = createFakeRealtimeRig();
  const client = await joined(rig);
  try {
    const chunk = { x: 0, z: 0 };
    const before = client.critical.revision;
    rig.server.sendCriticalData(chunk, [criticalOutput("ground", "terrain", 200, SLOPE)]);
    await rig.clock.advance(0);
    const data = client.critical.get(chunk);
    assertEquals(data?.revision, 1);
    assertEquals(data?.level, "level.yard");
    assertEquals(client.critical.heightAt(chunk, 32, 10), 1);
    assert(client.critical.revision > before);

    rig.server.sendCriticalData(chunk, [criticalOutput("ground", "terrain", 200, FLAT)], {
      revision: 1,
    });
    await rig.clock.advance(0);
    assertEquals(client.critical.heightAt(chunk, 0, 0), 0, "revision 1 again is stale");

    rig.server.sendCriticalData(chunk, [criticalOutput("ground", "terrain", 200, FLAT)]);
    await rig.clock.advance(0);
    assertEquals(client.critical.get(chunk)?.revision, 2);
    assertEquals(client.critical.heightAt(chunk, 0, 0), 1);
    assertEquals([...client.critical.chunks()].length, 1);
  } finally {
    client.close();
  }
});

Deno.test("messages for another Level or Game World are dropped", async () => {
  const rig = createFakeRealtimeRig();
  const client = await joined(rig);
  try {
    const output = [criticalOutput("ground", "terrain", 200, FLAT)];
    rig.server.sendCriticalData({ x: 0, z: 0 }, output, { level: "level.other" });
    rig.server.sendCriticalData({ x: 1, z: 0 }, output, { worldId: "world.other" });
    rig.server.critical.sendCriticalUnavailable({ x: 2, z: 0 }, "TAE8946", "boom", {});
    await rig.clock.advance(0);
    assertEquals(client.critical.get({ x: 0, z: 0 }), undefined);
    assertEquals(client.critical.get({ x: 1, z: 0 }), undefined);
    assertEquals(client.critical.failure({ x: 2, z: 0 })?.code, "TAE8946");
  } finally {
    client.close();
  }
});

Deno.test("a failure stays until the next CriticalData; Level change and leave clear", async () => {
  const rig = createFakeRealtimeRig();
  const client = await joined(rig);
  try {
    const chunk = { x: 0, z: 0 };
    rig.server.critical.sendCriticalUnavailable(chunk, "TAE8947", "slow");
    await rig.clock.advance(0);
    assertEquals(client.critical.failure(chunk)?.message, "slow");
    rig.server.sendCriticalData(chunk, [criticalOutput("ground", "terrain", 200, FLAT)]);
    await rig.clock.advance(0);
    assertEquals(client.critical.failure(chunk), undefined);
    assert(client.critical.get(chunk) !== undefined);

    const room = rig.server.rooms[0];
    rig.server.authority.changeLevel(room, "level.next");
    await rig.clock.advance(0);
    assertEquals(client.critical.get(chunk), undefined, "LevelChange clears");

    rig.server.sendCriticalData(chunk, [criticalOutput("ground", "terrain", 200, FLAT)], {
      level: "level.next",
    });
    await rig.clock.advance(0);
    assert(client.critical.get(chunk) !== undefined, "accepted while the change runs");
    const leaving = client.leaveRoom();
    await rig.clock.advance(0);
    await leaving;
    assertEquals(client.critical.get(chunk), undefined, "leave clears");
  } finally {
    client.close();
  }
});

Deno.test("Game tags decode with registered descriptors; unknown tags keep data undefined", async () => {
  const rig = createFakeRealtimeRig();
  const client = await joined(rig);
  try {
    const marks = defineCriticalData(10500, "Marks", TerrainDataDescriptor.payload);
    const outputs = [
      criticalOutput("marks", "marks", 10500, FLAT),
      criticalOutput("other", "other", 10501, FLAT),
    ];
    rig.server.sendCriticalData({ x: 0, z: 0 }, outputs);
    await rig.clock.advance(0);
    const unknown = client.critical.get({ x: 0, z: 0 })!.outputs[0].output;
    assertEquals(unknown, { kind: "game", tag: 10500, name: "", data: undefined });

    const unregister = client.registerCriticalData(marks);
    rig.server.sendCriticalData({ x: 0, z: 0 }, outputs);
    await rig.clock.advance(0);
    const known = client.critical.get({ x: 0, z: 0 })!.outputs[0].output;
    assertEquals(known.kind === "game" && known.name, "Marks");
    assertEquals(known.kind === "game" && (known.data as { samples: number }).samples, 2);
    unregister();
  } finally {
    client.close();
  }
});

Deno.test("descriptors registered after the data arrived decode the kept Chunk again", async () => {
  const rig = createFakeRealtimeRig();
  const client = await joined(rig);
  try {
    rig.server.sendCriticalData({ x: 0, z: 0 }, [criticalOutput("marks", "marks", 10600, FLAT)]);
    await rig.clock.advance(0);
    const before = client.critical.revision;
    assertEquals(client.critical.get({ x: 0, z: 0 })!.outputs[0].output.kind, "game");
    client.registerCriticalData(
      defineCriticalData(10600, "LateMarks", TerrainDataDescriptor.payload),
    );
    const output = client.critical.get({ x: 0, z: 0 })!.outputs[0].output;
    assertEquals(output.kind === "game" && output.name, "LateMarks");
    assertEquals(output.kind === "game" && (output.data as { samples: number }).samples, 2);
    assert(client.critical.revision > before, "the store tells its readers");
    assertEquals(client.critical.get({ x: 0, z: 0 })!.revision, 1, "same revision, decoded");
  } finally {
    client.close();
  }
});

Deno.test("TAE8119 names the real registration API (registerCriticalData)", () => {
  const error = realtimeErrors.criticalDataInvalid({ level: "l", stepId: "s", reason: "r" });
  assert(error.fix.includes("game.room.realtime?.registerCriticalData("), error.fix);
  assert(!error.fix.includes("registerGameProtocol"), error.fix);
});

Deno.test("an undecodable payload (TAE8119) does not apply the Chunk", async () => {
  const rig = createFakeRealtimeRig();
  const client = await joined(rig);
  try {
    rig.server.sendCriticalData({ x: 0, z: 0 }, [
      criticalOutput("ground", "terrain", 200, FLAT),
      criticalOutput("rooms", "layout", 201, new Uint8Array([0x91, 0x01])),
    ]);
    await rig.clock.advance(0);
    assertEquals(client.critical.get({ x: 0, z: 0 }), undefined);
    rig.server.sendCriticalData({ x: 0, z: 0 }, [criticalOutput("ground", "terrain", 200, FLAT)]);
    await rig.clock.advance(0);
    assert(findOutput(client.critical.get({ x: 0, z: 0 })!, "terrain") !== undefined);
  } finally {
    client.close();
  }
});

Deno.test("sendCriticalParams sends the setting and resolves with the result", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.critical.onCriticalParams = (_player, params) =>
    params.recipe === null ? { ok: true } : { ok: false, code: "TAE8948" };
  const client = await joined(rig);
  try {
    const refused = client.sendCriticalParams("level.yard", {
      name: "yard.sample",
      seed: 9,
      overrides: { "terrain.b": 2, "terrain.a": "felt", "rocks.on": true },
    });
    await rig.clock.advance(0);
    assertEquals(await refused, { ok: false, code: "TAE8948", revision: 0 });
    const sent = rig.server.receivedOf("CriticalParams")[0];
    assertEquals(sent.recipe?.overrides, [
      { key: "rocks.on", json: "true" },
      { key: "terrain.a", json: '"felt"' },
      { key: "terrain.b", json: "2" },
    ]);
    const ended = client.sendCriticalParams("level.yard", null);
    await rig.clock.advance(0);
    assertEquals((await ended).ok, true);
  } finally {
    client.close();
  }
});

Deno.test("sendCriticalParams rejects with TAE8120 offline, on timeout and on leave", async () => {
  const rig = createFakeRealtimeRig();
  rig.server.critical.onCriticalParams = () => null;
  const offline = await rig.connected();
  await rejectsWith(offline.sendCriticalParams("level.yard", null), "TAE8120");
  offline.close();

  const client = await joined(rig);
  try {
    const timeoutCheck = rejectsWith(client.sendCriticalParams("level.yard", null), "TAE8120");
    await rig.clock.advance(CRITICAL_PARAMS_TIMEOUT_MS + 1);
    await timeoutCheck;

    const leftCheck = rejectsWith(client.sendCriticalParams("level.yard", null), "TAE8120");
    const leaving = client.leaveRoom();
    await rig.clock.advance(0);
    await leaving;
    await leftCheck;
  } finally {
    client.close();
  }
});
