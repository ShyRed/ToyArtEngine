/**
 * Stable IDs (M04 §4.3, CORE-12, D5): the patterns (one-segment entry ids, the ":" scope reserve,
 * "root"), and the `stableIds` index maintained by query hooks: add, remove, despawn, replace,
 * TAE1009 for a duplicate (thrown outside phases, logged at the flush inside them) and TAE1010 for
 * a malformed value.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { type ErrorCode, isToyArtError, ToyArtError } from "../errors/toyart_error.ts";
import { captureLogs } from "../log/logger.ts";
import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import {
  ENTRY_ID_PATTERN,
  isLocalRef,
  isStableId,
  MAX_STABLE_ID_LENGTH,
  STABLE_ID_PATTERN,
} from "./stable_ids.ts";

function throwsCode(fn: () => unknown, code: ErrorCode): ToyArtError {
  const error = assertThrows(fn, ToyArtError);
  assert(isToyArtError(error, code), `expected ${code}, got ${error.code}: ${error.message}`);
  return error;
}

Deno.test("Stable ID patterns: segments, root, the ':' scope reserve and the length limit", () => {
  for (const id of ["crate-1", "crate-1/lid", "a/b/c", "0", "root-shelf", "x/root"]) {
    assert(isStableId(id), id);
  }
  for (const id of ["", "root", "root/lid", "Crate", "a:b", "scope:crate-1", "-a", "a//b", "a/"]) {
    assert(!isStableId(id), id);
  }
  const segment = "a".repeat(40);
  assert(isStableId(segment));
  assert(!isStableId("a".repeat(41)));
  const long = Array.from({ length: 13 }, () => segment).join("/");
  assert(long.length > MAX_STABLE_ID_LENGTH && STABLE_ID_PATTERN.test(long));
  assert(!isStableId(long), "the pattern matches, the length check rejects");
  assert(ENTRY_ID_PATTERN.test("root") && ENTRY_ID_PATTERN.test("crate-1"));
  assert(!ENTRY_ID_PATTERN.test("crate-1/lid") && !ENTRY_ID_PATTERN.test("a:b"));
  // Child paths become `$overrides` keys, where these two are banned (TAE7208).
  assert(!ENTRY_ID_PATTERN.test("constructor") && !ENTRY_ID_PATTERN.test("prototype"));
  assert(ENTRY_ID_PATTERN.test("constructor-1") && ENTRY_ID_PATTERN.test("my-prototype"));
  assert(isLocalRef("~1") && isLocalRef("~120"));
  assert(!isLocalRef("~0") && !isLocalRef("~") && !isLocalRef("1") && !isLocalRef("~01"));
});

Deno.test("the index follows add, remove and despawn outside phases", () => {
  const simulation = createSimulation();
  const { world } = simulation;
  const ids = world.resource("stableIds");
  assertEquals(ids.size, 0);
  const crate = world.spawn({ uid: { value: "crate-1" } });
  const lid = world.spawn({ uid: { value: "crate-1/lid" }, parent: { entity: crate.id } });
  assertEquals([ids.get("crate-1"), ids.get("crate-1/lid"), ids.size], [crate.id, lid.id, 2]);
  assertEquals([ids.uidOf(crate.id), ids.uidOf(lid.id)], ["crate-1", "crate-1/lid"]);
  assertEquals(ids.get("missing"), undefined);
  world.remove(lid, "uid");
  assertEquals([ids.get("crate-1/lid"), ids.uidOf(lid.id), ids.size], [undefined, undefined, 1]);
  world.add(lid, "uid", { value: "crate-1/cover" });
  assertEquals(ids.get("crate-1/cover"), lid.id);
  world.despawn(crate); // despawns the child too
  assertEquals([ids.get("crate-1"), ids.get("crate-1/cover"), ids.size], [undefined, undefined, 0]);
  simulation.dispose();
});

Deno.test("replacing uid data in place: a stale entry never answers, and its value can be reused", () => {
  const simulation = createSimulation();
  const { world } = simulation;
  const ids = world.resource("stableIds");
  const a = world.spawn({ uid: { value: "first" } });
  world.add(a, "uid", { value: "renamed" }); // replace: no hook in core
  assertEquals(ids.get("first"), undefined);
  assertEquals(ids.uidOf(a.id), "renamed", "uidOf reads the live Component");
  const b = world.spawn({ uid: { value: "first" } });
  assertEquals(ids.get("first"), b.id, "the stale entry gave way; no TAE1009");
  simulation.dispose();
});

Deno.test("TAE1009 outside phases: the second Entity keeps the Component but is not indexed", () => {
  const simulation = createSimulation();
  const { world } = simulation;
  const ids = world.resource("stableIds");
  const first = world.spawn({ uid: { value: "player" } });
  const error = throwsCode(() => world.spawn({ uid: { value: "player" } }), "TAE1009");
  assert(error.message.includes("player"));
  assertEquals([ids.get("player"), ids.size], [first.id, 1]);
  simulation.dispose();
});

Deno.test("TAE1010 for a malformed value, with a suggestion", () => {
  const simulation = createSimulation({ validate: false });
  const { world } = simulation;
  const error = throwsCode(() => world.spawn({ uid: { value: "Crate 1" } }), "TAE1010");
  assert(error.message.includes('"crate-1"'), error.message);
  throwsCode(() => world.spawn({ uid: { value: "" } }), "TAE1010");
  assertEquals(world.resource("stableIds").size, 0);
  simulation.dispose();
});

Deno.test("TAE1009 inside a phase is logged at the phase-end flush, not thrown", () => {
  const spawner = defineSystem({
    phase: "tick",
    run(world, ctx) {
      if (ctx.time.tick === 0) {
        world.spawn({ uid: { value: "twin" } });
        world.spawn({ uid: { value: "twin" } });
      }
    },
  });
  const simulation = createSimulation({
    plugins: [definePlugin({ name: "twins", doc: "Spawns twins.", systems: { spawner } })],
  });
  const logs = captureLogs();
  try {
    simulation.step(1);
  } finally {
    logs.dispose();
  }
  assertEquals(logs.records.filter((record) => record.code === "TAE1009").length, 1);
  assertEquals(simulation.world.resource("stableIds").size, 1);
  simulation.dispose();
});
