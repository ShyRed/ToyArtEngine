/**
 * The editor's Open World seam (M13 §16.2): it mirrors `game.openWorld` (active, centre, rings,
 * Chunks with failed data marked, change events, teleports), reads edited terrain heights and
 * materials of the Chunk under a position, localizes refused brushes and turns rejections into
 * failed results; `createEditorHost` exposes it as `host.openWorld`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { TerrainField, Vec3 } from "@toyart/core";
import type { GameErrorInfo } from "@toyart/net";
import { DEFAULT_STREAMING_RINGS } from "@toyart/world";
import { createOpenWorldFacade } from "../open_world/open_world_facade.ts";
import type {
  GameActionOutcome,
  GameOpenWorldFacade,
  OpenWorldChunkInfo,
} from "../open_world/open_world_types.ts";
import { createEditorOpenWorld, type EditorOpenWorldSource } from "./editor_open_world.ts";

/** A 3 × 3 terrain field (32 m spacing) whose height is `x / 8` m, Chunk-local. */
function slopeField(names: readonly string[]): TerrainField {
  const heights = new Float32Array(9);
  for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) heights[z * 3 + x] = x * 4;
  return { samples: 3, heights, materials: new Uint8Array(9), materialNames: names };
}

function info(key: { x: number; z: number }, data: OpenWorldChunkInfo["data"]): OpenWorldChunkInfo {
  return {
    key,
    state: "render",
    desired: "render",
    data,
    revision: 1,
    editSeq: 3,
    editOps: 3,
    colliders: false,
    stalled: data === "full",
    generationMs: null,
  };
}

/** A fake active facade with two Chunks, recorded teleports and scripted brush answers. */
function fakeFacade() {
  const listeners: ((chunk: OpenWorldChunkInfo) => void)[] = [];
  const teleports: Vec3[] = [];
  const answers: (GameActionOutcome<{ ops: [] }> | Error)[] = [];
  const facade: GameOpenWorldFacade = {
    ...createOpenWorldFacade({} as never),
    active: true,
    center: { x: 2, z: -1 },
    chunks(out = []) {
      out.length = 0;
      out.push(info({ x: 2, z: -1 }, "full"), info({ x: 3, z: -1 }, "refused"));
      return out;
    },
    onChunk(listener) {
      listeners.push(listener);
      return () => listeners.splice(listeners.indexOf(listener), 1);
    },
    teleport: (position) => void teleports.push({ ...position }),
    editTerrain() {
      const answer = answers.shift()!;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
  };
  return { facade, listeners, teleports, answers };
}

function source(facade: GameOpenWorldFacade, localized: GameErrorInfo[]): EditorOpenWorldSource {
  return {
    openWorld: facade,
    worldId: () => "world-7",
    terrainOf: (key) => (key.x === 2 && key.z === -1 ? slopeField(["grass", "sand"]) : undefined),
    localize(error) {
      localized.push(error);
      return `text of ${error.key}`;
    },
    focusPosition: () => ({ x: 150, y: 3, z: -40 }),
  };
}

Deno.test("the seam mirrors game.openWorld's state, Chunks, changes and teleports", () => {
  const fake = fakeFacade();
  const seam = createEditorOpenWorld(source(fake.facade, []));
  assertEquals([seam.active, seam.worldId, seam.center(), seam.rings], [
    true,
    "world-7",
    { x: 2, z: -1 },
    DEFAULT_STREAMING_RINGS,
  ]);
  assertEquals(seam.chunks(), [
    { key: { x: 2, z: -1 }, state: "render", stalled: true, failed: false, editOps: 3 },
    { key: { x: 3, z: -1 }, state: "render", stalled: false, failed: true, editOps: 3 },
  ]);
  let changes = 0;
  const stop = seam.onChange(() => changes++);
  fake.listeners[0](info({ x: 2, z: -1 }, "full"));
  stop();
  assertEquals([changes, fake.listeners.length], [1, 0]);
  seam.teleport({ x: 1, y: 2, z: 3 });
  assertEquals(fake.teleports, [{ x: 1, y: 2, z: 3 }]);
  assertEquals(seam.playerPosition(), { x: 150, y: 3, z: -40 });
});

Deno.test("heights and materials come from the terrain of the Chunk under the position", () => {
  const seam = createEditorOpenWorld(source(fakeFacade().facade, []));
  // Chunk (2, -1) spans x 128..192, z -64..0; Chunk-local x 16 → 16 / 8 = 2 m.
  assertEquals(seam.heightAt(144, -10), 2);
  assertEquals(seam.materialsAt(144, -10), ["grass", "sand"]);
  assertEquals(seam.heightAt(200, -10), null); // Chunk (3, -1): no terrain
  assertEquals(seam.materialsAt(200, -10), []);
});

Deno.test("refused brushes carry the String Table text; rejections become failures", async () => {
  const fake = fakeFacade();
  const localized: GameErrorInfo[] = [];
  const seam = createEditorOpenWorld(source(fake.facade, localized));
  const brush = { mode: "raise", center: { x: 0, y: 0, z: 0 }, radius: 2, strength: 0.5 } as const;
  fake.answers.push({ ok: true, result: { ops: [] } });
  fake.answers.push({ ok: false, code: "TAE8951", key: "engine.errors.editNotAllowed" });
  fake.answers.push(new Error("M13: not implemented"));
  assertEquals(await seam.editTerrain(brush), { ok: true, code: "", key: "" });
  assertEquals(await seam.editTerrain(brush), {
    ok: false,
    code: "TAE8951",
    key: "engine.errors.editNotAllowed",
    text: "text of engine.errors.editNotAllowed",
  });
  assertEquals(localized, [{ code: "TAE8951", key: "engine.errors.editNotAllowed", params: {} }]);
  assertEquals(await seam.editTerrain(brush), {
    ok: false,
    code: "",
    key: "",
    text: "M13: not implemented",
  });
});
