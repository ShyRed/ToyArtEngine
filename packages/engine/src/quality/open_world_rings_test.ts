/**
 * Open World rings on the current Quality (AST-18; M18 contract §11): `low` requests render 2 /
 * low detail 4, other levels keep 3 / 6, never beyond the Level's rings or the server's limits; a
 * Quality switch re-clamps the rings and hands the changes to the streamer once.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { World } from "@toyart/core";
import type { QualityLevel } from "@toyart/render";
import { ChunkStreamer, type ChunkTransition } from "@toyart/world";
import { applyQualityRings, clampStreamingRings, renderQualityOf } from "./open_world_rings.ts";

const level = { simulate: 1, render: 3, lowDetail: 6 };
const server = { simulateRadius: 1, renderRadius: 3, lowDetailRadius: 6 };

/** A World whose linked Game has a renderer at `quality` (null: no renderer). */
function worldAt(state: { quality: QualityLevel | null }): World {
  const game = {
    get renderer() {
      return state.quality === null ? undefined : { quality: state.quality };
    },
  };
  return {
    registry: { resources: () => [{ name: "gameLink" }] },
    resource: () => ({ game }),
  } as unknown as World;
}

Deno.test("clampStreamingRings: low → 2 / 4, medium and high keep 3 / 6, server limits win", () => {
  assertEquals(clampStreamingRings(level, server, "low"), { simulate: 1, render: 2, lowDetail: 4 });
  assertEquals(clampStreamingRings(level, server, "medium"), level);
  assertEquals(clampStreamingRings(level, server, "high"), level);
  assertEquals(clampStreamingRings(level, server, null), level, "headless: no Quality");
  assertEquals(
    clampStreamingRings(level, { ...server, lowDetailRadius: 3 }, "high"),
    { simulate: 1, render: 3, lowDetail: 3 },
  );
  assertEquals(
    clampStreamingRings({ simulate: 1, render: 1, lowDetail: 2 }, server, "low"),
    { simulate: 1, render: 1, lowDetail: 2 },
  );
});

Deno.test("renderQualityOf reads the linked Game's renderer", () => {
  assertEquals(renderQualityOf(worldAt({ quality: "medium" })), "medium");
  assertEquals(renderQualityOf(worldAt({ quality: null })), null);
});

Deno.test("applyQualityRings: a switch to low shrinks the rings once; back to high grows them", () => {
  const quality = { quality: "high" as QualityLevel | null };
  const world = worldAt(quality);
  const streamer = new ChunkStreamer({ rings: level });
  const out: ChunkTransition[] = [];
  streamer.update({ x: 10, y: 0, z: 10 }, out);
  const state = { rings: level, ringsQuality: "high" as QualityLevel | null };
  assertEquals(applyQualityRings(world, state, level, server, streamer, out), 0, "unchanged");
  quality.quality = "low";
  const shrunk = applyQualityRings(world, state, level, server, streamer, out);
  assertEquals(shrunk, 24 + 88);
  assertEquals([state.ringsQuality, state.rings.render, streamer.rings.lowDetail], ["low", 2, 4]);
  assertEquals(applyQualityRings(world, state, level, server, streamer, out), 0, "only once");
  quality.quality = "medium";
  assertEquals(applyQualityRings(world, state, level, server, streamer, out), 24 + 88);
  quality.quality = "high";
  assertEquals(applyQualityRings(world, state, level, server, streamer, out), 0, "same rings");
  assertEquals(state.ringsQuality, "high");
});
