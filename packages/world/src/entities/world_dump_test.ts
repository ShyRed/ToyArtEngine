/**
 * The World dump (DEV-16, D1, M04 §5.5): both purposes, the round trip into a fresh World (equal
 * `hashWorld`, `-0` included), Tick rebasing (a squash started 10 Ticks before the dump has started
 * 10 Ticks before "now" after loading into a World at another Tick), a reference from a selected
 * Entity to an unselected Entity with a uid (written as its Stable ID, resolved on load), non-finite
 * strings restored, and validation through `loadDocument(worldDumpFormat)`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { loadDocument } from "@toyart/assets";
import { createGame, hashWorld } from "@toyart/engine";
import { dumpWorld, loadWorldDump, worldDumpFormat } from "./world_dump.ts";

/** A started headless Game. */
async function started() {
  const game = createGame({ headless: true });
  await game.start();
  return game;
}

Deno.test("save and dump round trip into a fresh World with an equal State Hash (-0 included)", async () => {
  for (const purpose of ["dump", "save"] as const) {
    const source = await started();
    const target = await started();
    try {
      const world = source.world;
      const anchor = world.spawn({
        uid: { value: "anchor" },
        transform: { position: { x: -0, y: 2, z: 3 } },
      });
      world.spawn({
        transform: { position: { x: 1, y: -0, z: 0 } },
        camera: { follow: anchor.id, zoom: 1.25 },
      });
      world.spawn({
        uid: { value: "hat" },
        transform: {},
        parent: { entity: anchor.id, position: { x: 0, y: 1, z: 0 } },
      });
      source.step(1); // core.hierarchy derives the hat's transform, as loading does
      const dump = dumpWorld(world, { purpose });
      assertEquals(dump.purpose, purpose);
      assert(dump.negativeZero.length >= 2);
      const json = JSON.parse(JSON.stringify(dump));
      loadWorldDump(target.world, json);
      assertEquals(hashWorld(target.world), hashWorld(world));
    } finally {
      source.stop();
      target.stop();
    }
  }
});

Deno.test("tick fields are rebased by world tick - dump tick", async () => {
  const source = await started();
  const target = await started();
  try {
    source.step(30);
    const squasher = source.world.spawn({ uid: { value: "squasher" }, transform: {}, squash: {} });
    squasher.squash.startTick = source.world.resource("time").tick - 10;
    squasher.squash.kind = "land";
    const dump = dumpWorld(source.world);
    target.step(100);
    loadWorldDump(target.world, dump);
    const loaded = target.world.get(target.world.resource("stableIds").get("squasher")!)!;
    assertEquals(loaded.squash!.startTick, target.world.resource("time").tick - 10);
    assertEquals(loaded.squash!.kind, "land");
  } finally {
    source.stop();
    target.stop();
  }
});

Deno.test("a dump from a later Tick loaded into an earlier World clamps rebased Ticks at 0", async () => {
  const source = await started();
  const target = await started();
  try {
    source.step(40);
    const squasher = source.world.spawn({ uid: { value: "squasher" }, transform: {}, squash: {} });
    squasher.squash.startTick = source.world.resource("time").tick - 1;
    squasher.squash.kind = "land";
    const never = source.world.spawn({ uid: { value: "never" }, transform: {}, squash: {} });
    never.squash.startTick = -1;
    target.step(5);
    loadWorldDump(target.world, dumpWorld(source.world));
    const loaded = (uid: string) => target.world.get(target.world.resource("stableIds").get(uid)!)!;
    // 39 - 40 + 5 = 4 stays a real Tick; nothing turns into -1 ("none") or below.
    assertEquals(loaded("squasher").squash!.startTick, 4);
    assertEquals(loaded("never").squash!.startTick, -1);
    const early = await started();
    try {
      source.world.get(squasher.id)!.squash!.startTick = 2;
      loadWorldDump(early.world, dumpWorld(source.world));
      const clamped = early.world.get(early.world.resource("stableIds").get("squasher")!)!;
      assertEquals(clamped.squash!.startTick, 0);
      // The loaded World dumps and loads again: every Tick is still valid.
      const fresh = await started();
      try {
        loadWorldDump(fresh.world, dumpWorld(early.world));
      } finally {
        fresh.stop();
      }
    } finally {
      early.stop();
    }
  } finally {
    source.stop();
    target.stop();
  }
});

Deno.test("a selected Entity's reference to an unselected uid Entity resolves on load", async () => {
  const source = await started();
  const target = await started();
  try {
    const door = source.world.spawn({ uid: { value: "door" }, transform: {} });
    const camera = source.world.spawn({ uid: { value: "cam" }, camera: { follow: door.id } });
    const dump = dumpWorld(source.world, { select: [camera.id], components: ["camera"] });
    assertEquals(dump.entities, [{ id: "cam", camera: dump.entities[0].camera }]);
    assertEquals(dump.entities[0].camera!.follow, "door");
    assertEquals(dump.droppedRefs, []);
    const liveDoor = target.world.spawn({ uid: { value: "door" }, transform: {} });
    loadWorldDump(target.world, dump);
    const loaded = target.world.get(target.world.resource("stableIds").get("cam")!)!;
    assertEquals(loaded.camera!.follow, liveDoor.id);
  } finally {
    source.stop();
    target.stop();
  }
});

Deno.test("non-finite numbers come back from their strings; the dump validates as a document", async () => {
  const source = await started();
  const target = await started();
  try {
    const broken = source.world.spawn({ uid: { value: "broken" }, transform: {} });
    broken.transform.position.x = Number.NaN;
    broken.transform.position.z = Number.NEGATIVE_INFINITY;
    const dump = dumpWorld(source.world);
    const loaded = loadDocument(worldDumpFormat, JSON.stringify(dump), {
      registry: source.world.registry,
    });
    assertEquals(loaded.level, { name: null, id: null });
    loadWorldDump(target.world, JSON.parse(JSON.stringify(dump)));
    const back = target.world.get(target.world.resource("stableIds").get("broken")!)!;
    assert(Number.isNaN(back.transform!.position.x));
    assertEquals(back.transform!.position.z, Number.NEGATIVE_INFINITY);
  } finally {
    source.stop();
    target.stop();
  }
});
