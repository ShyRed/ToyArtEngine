/**
 * CORE-14 / invariant 3: inside a phase, structural changes change nothing the World reports until
 * the phase-end flush; outside a phase they apply at once (§3.4).
 */

import { assert, assertEquals, assertFalse, assertStrictEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "../loop/simulation.ts";
import { definePlugin } from "../schedule/plugin.ts";
import { defineSystem } from "../schedule/system.ts";
import type { Entity } from "./entity.ts";
import { createTestWorld, inPhase, TestLog, TestMover } from "./test_world.ts";

Deno.test("spawn inside a phase returns a pending Entity that only the flush makes live", () => {
  const world = createTestWorld();
  const query = world.query({ with: ["transform"] });
  let pending: Entity | undefined;
  inPhase(world, "tick", () => {
    const entity = world.spawn({ transform: { position: { x: 2 } }, name: { value: "new" } });
    pending = entity;
    assertEquals(entity.id, 1);
    assertEquals(entity.transform.position.x, 2);
    assertEquals(world.get(entity.id), undefined);
    assertFalse(world.isAlive(entity));
    assertEquals(world.findByName("new"), undefined);
    assertFalse(query.has(entity));
    assertEquals([world.size, query.size, world.entities.length], [0, 0, 0]);
  });
  assert(pending !== undefined);
  assert(world.isAlive(pending));
  assertStrictEquals(world.get(pending.id), pending);
  assertStrictEquals(world.findByName("new"), pending);
  assertEquals<readonly Entity[]>(query.entities, [pending]);
});

Deno.test("add/remove/despawn inside a phase are queued; field writes are immediate", () => {
  const world = createTestWorld();
  const a = world.spawn({ transform: {}, ecsTestMover: {} });
  const b = world.spawn({ transform: {} });
  const movers = world.query({ with: ["ecsTestMover"] });
  inPhase(world, "tick", () => {
    world.add(b, "ecsTestMover", { speed: 1 });
    assertFalse(world.has(b, "ecsTestMover"));
    assertFalse("ecsTestMover" in b);
    assertFalse(movers.has(b));

    world.remove(a, "ecsTestMover");
    assert(world.has(a, "ecsTestMover"));
    assert(movers.has(a));

    world.despawn(a);
    world.despawn(a);
    assert(world.isAlive(a));
    assertStrictEquals(world.get(a.id), a);

    b.transform.position.x = 5;
    assertEquals(b.transform.position.x, 5);
  });
  assertFalse(world.isAlive(a));
  assert(world.has(b, "ecsTestMover"));
  assertEquals(movers.entities, [b]);
  assertEquals(b.transform.position.x, 5);
});

Deno.test("adding a `without` Component while iterating keeps the iteration consistent", () => {
  const world = createTestWorld();
  for (let i = 0; i < 6; i++) world.spawn({ transform: {} });
  const visible = world.query({ with: ["transform"], without: ["hidden"] });
  const visited: number[] = [];
  inPhase(world, "tick", () => {
    for (const entity of visible) {
      visited.push(entity.id);
      world.add(entity, "hidden");
      if (entity.id % 2 === 0) world.despawn(entity);
      world.spawn({ transform: {} });
    }
    assertEquals(visible.size, 6);
  });
  assertEquals(visited, [1, 2, 3, 4, 5, 6]);
  assertEquals(visible.entities.map((e) => e.id).sort((a, b) => a - b), [7, 8, 9, 10, 11, 12]);
  assertEquals(world.size, 9);
});

Deno.test("queued commands apply in FIFO order, including adds to pending Entities", () => {
  const world = createTestWorld();
  inPhase(world, "tick", () => {
    const entity = world.spawn({ transform: {} });
    world.add(entity, "ecsTestMover", { speed: 1 });
    world.remove(entity, "ecsTestMover");
    world.add(entity, "ecsTestMover", { speed: 2 });
    world.add(entity, "hidden");
    world.remove(entity, "hidden");
  });
  const entity = world.get(1 as never);
  assert(entity !== undefined);
  assertEquals(entity.ecsTestMover?.speed, 2);
  assertFalse(world.has(entity, "hidden"));
});

Deno.test("a despawn queued before an add wins; the add finds no Entity and does nothing", () => {
  const world = createTestWorld();
  const entity = world.spawn({ transform: {} });
  inPhase(world, "tick", () => {
    world.despawn(entity);
    world.add(entity, "hidden");
  });
  assertFalse(world.isAlive(entity));
  assertThrows(() => world.add(entity, "hidden"), Error, "TAE1002");
});

Deno.test("a spawn and despawn queued in one phase apply in FIFO order at the flush", () => {
  const world = createTestWorld();
  const log: string[] = [];
  const query = world.query({ with: ["transform"] });
  query.onEntityAdded((e) => log.push(`+${e.id}`));
  query.onEntityRemoved((e) => log.push(`-${e.id}`));
  let spawned: Entity | undefined;
  inPhase(world, "tick", () => {
    spawned = world.spawn({ transform: {} });
    world.despawn(spawned);
  });
  assertEquals(log, ["+1", "-1"]);
  assertEquals(world.size, 0);
  assert(spawned !== undefined && !world.isAlive(spawned));
});

Deno.test("structural changes made by hooks apply in the next round of the same flush", () => {
  const world = createTestWorld();
  const movers = world.query({ with: ["ecsTestMover"] });
  const frozen = world.query({ with: ["ecsTestFrozen"] });
  const log: string[] = [];
  movers.onEntityAdded((e) => {
    log.push(`mover ${e.id} (deferring: ${world.isDeferring})`);
    world.add(e, "ecsTestFrozen");
    log.push(`frozen visible yet: ${world.has(e, "ecsTestFrozen")}`);
  });
  frozen.onEntityAdded((e) => log.push(`frozen ${e.id}`));
  inPhase(world, "tick", () => {
    world.spawn({ ecsTestMover: {} });
  });
  assertEquals(log, ["mover 1 (deferring: true)", "frozen visible yet: false", "frozen 1"]);
  assertEquals(frozen.size, 1);
});

Deno.test("a runaway hook cascade throws TAE1007, inside a phase and outside", () => {
  const world = createTestWorld();
  const movers = world.query({ with: ["ecsTestMover"] });
  const stop = movers.onEntityAdded(() => {
    world.spawn({ ecsTestMover: {} });
  }, { existing: "skip" });
  const inside = assertThrows(() =>
    inPhase(world, "tick", () => world.spawn({ ecsTestMover: {} }))
  );
  assert(isToyArtError(inside, "TAE1007"), String(inside));
  assertEquals(world.phase, null);
  assertEquals(world.size, 16, "16 rounds applied, the 17th refused");

  const outside = assertThrows(() => world.spawn({ ecsTestMover: {} }));
  assert(isToyArtError(outside, "TAE1007"), String(outside));
  stop();
  // The World keeps working afterwards.
  inPhase(world, "tick", () => world.spawn({ transform: {} }));
  assertEquals(world.query({ with: ["transform"] }).size, 1);
});

Deno.test("ensure inside a phase: one pending object per Entity and name; appends survive the flush", () => {
  const world = createTestWorld();
  const entity = world.spawn({ transform: {} });
  inPhase(world, "postTick", () => {
    const first = world.ensure(entity, TestLog.name);
    first.entries.push("a");
    const second = world.ensure(entity, TestLog.name);
    assertStrictEquals(second, first);
    second.entries.push("b");
    assertFalse(world.has(entity, "ecsTestLog"));
  });
  assertEquals(entity.ecsTestLog?.entries, ["a", "b"]);
  // After the flush, ensure returns the attached data.
  assertStrictEquals(world.ensure(entity, TestLog.name), entity.ecsTestLog);
});

Deno.test("ensure inside a phase returns a queued add's data and a pending spawn's data", () => {
  const world = createTestWorld();
  const entity = world.spawn({ transform: {} });
  inPhase(world, "tick", () => {
    world.add(entity, TestMover.name, { speed: 4 });
    const mover = world.ensure(entity, TestMover.name);
    assertEquals(mover.speed, 4);
    mover.speed = 6;
    const fresh = world.spawn({ ecsTestLog: { entries: ["x"] } });
    assertStrictEquals(world.ensure(fresh, "ecsTestLog"), fresh.ecsTestLog);
  });
  assertEquals(entity.ecsTestMover?.speed, 6);
});

Deno.test("the scheduler flushes after every phase run, so later phases of the same Tick see changes", () => {
  const seen: string[] = [];
  const plugin = definePlugin({
    name: "deferTest",
    systems: {
      spawnInPreTick: defineSystem({
        phase: "preTick",
        run(world, ctx) {
          if (ctx.time.tick === 0) world.spawn({ transform: {} });
        },
      }),
      hideInTick: defineSystem({
        phase: "tick",
        queries: { visible: { with: ["transform"], without: ["hidden"] } },
        run(world, ctx) {
          seen.push(`tick ${ctx.time.tick}: ${ctx.queries.visible.size} visible`);
          for (const entity of ctx.queries.visible) world.add(entity, "hidden");
          seen.push(`tick ${ctx.time.tick}: still ${ctx.queries.visible.size} visible`);
        },
      }),
      countInPostTick: defineSystem({
        phase: "postTick",
        queries: { hidden: { with: ["hidden"] } },
        run(_world, ctx) {
          seen.push(`postTick ${ctx.time.tick}: ${ctx.queries.hidden.size} hidden`);
        },
      }),
    },
  });
  const simulation = createSimulation({ plugins: [plugin] });
  simulation.step(1);
  assertEquals(seen, ["tick 0: 1 visible", "tick 0: still 1 visible", "postTick 0: 1 hidden"]);
  assertEquals(simulation.world.phase, null);
  simulation.dispose();
});

Deno.test("outside a phase, a removed hook that removes a sibling Component runs exactly once", () => {
  const world = createTestWorld();
  const both = world.query({ with: ["ecsTestMover", "ecsTestFrozen"] });
  const log: string[] = [];
  both.onEntityRemoved((e) => {
    log.push(`-${e.id} member=${both.has(e)} mover=${world.has(e, "ecsTestMover")}`);
    // The cleanup pattern the TAE1007 fix text recommends: check, then remove the sibling.
    if (world.has(e, "ecsTestFrozen")) world.remove(e, "ecsTestFrozen");
  });
  const entity = world.spawn({ ecsTestMover: {}, ecsTestFrozen: {} });
  world.remove(entity, "ecsTestMover");
  assertEquals(log, ["-1 member=false mover=true"]);
  assertFalse(world.has(entity, "ecsTestMover"));
  assertFalse(world.has(entity, "ecsTestFrozen"));
  assertEquals(both.size, 0);
});

Deno.test("outside a phase, a removed hook that removes a sibling during despawn runs exactly once", () => {
  const world = createTestWorld();
  const both = world.query({ with: ["ecsTestMover", "ecsTestFrozen"] });
  const notFrozen = world.query({ with: ["ecsTestMover"], without: ["ecsTestFrozen"] });
  const log: string[] = [];
  both.onEntityRemoved((e) => {
    log.push(`-${e.id}`);
    if (world.has(e, "ecsTestFrozen")) world.remove(e, "ecsTestFrozen");
  });
  notFrozen.onEntityAdded((e) => log.push(`+notFrozen ${e.id}`), { existing: "skip" });
  const entity = world.spawn({ ecsTestMover: {}, ecsTestFrozen: {} });
  world.despawn(entity);
  assertEquals(log, ["-1"], "the dying Entity joins no Query when a hook removes a Component");
  assertFalse(world.isAlive(entity));
  assertEquals([both.size, notFrozen.size, world.size], [0, 0, 0]);
});

Deno.test("outside a phase, a removed hook that adds the excluded Component runs exactly once", () => {
  const world = createTestWorld();
  const notFrozen = world.query({ with: ["ecsTestMover"], without: ["ecsTestFrozen"] });
  const log: string[] = [];
  notFrozen.onEntityRemoved((e) => {
    log.push(`-${e.id}`);
    if (!world.has(e, "ecsTestFrozen")) world.add(e, "ecsTestFrozen");
  });
  const entity = world.spawn({ ecsTestMover: {} });
  world.add(entity, "ecsTestFrozen");
  assertEquals(log, ["-1"]);
  assert(world.has(entity, "ecsTestFrozen"));
  assertEquals(notFrozen.size, 0);
});
