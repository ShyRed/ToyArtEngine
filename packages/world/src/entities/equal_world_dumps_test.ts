import { assert, assertEquals } from "@std/assert";
import { createGame } from "@toyart/engine";
import { describeWorldDumpDifferences, equalWorldDumps } from "./equal_world_dumps.ts";
import { dumpWorld, type WorldDumpDocument } from "./world_dump.ts";

/** A started headless Game. */
async function started() {
  const game = createGame({ headless: true });
  await game.start();
  return game;
}

/** A dump with these entities and otherwise fixed fields. */
function dumpOf(entities: readonly Record<string, unknown>[], tick = 0): WorldDumpDocument {
  return {
    type: "worldDump",
    formatVersion: 1,
    tick,
    seed: 1,
    level: { name: null, id: null },
    purpose: "dump",
    componentVersions: { transform: 1 },
    droppedRefs: [],
    nonFinite: [],
    negativeZero: [],
    entities: entities as WorldDumpDocument["entities"],
  };
}

Deno.test("dumps of the same state in another spawn order are equal", async () => {
  const first = await started();
  const second = await started();
  try {
    const a = first.world;
    const crate = a.spawn({ uid: { value: "crate" }, transform: {} });
    a.spawn({ transform: { position: { x: 1, y: 0, z: 0 } }, camera: { follow: crate.id } });
    const b = second.world;
    b.spawn({ transform: { position: { x: 9, y: 0, z: 0 } } }).id; // despawned below
    const unnamed = b.spawn({ transform: { position: { x: 1, y: 0, z: 0 } } });
    const crate2 = b.spawn({ uid: { value: "crate" }, transform: {} });
    b.add(unnamed, "camera", { follow: crate2.id });
    b.despawn(b.entities.find((entity) => entity.transform?.position.x === 9)!);
    second.step(3);
    assert(equalWorldDumps(dumpWorld(a), dumpWorld(b)));
  } finally {
    first.stop();
    second.stop();
  }
});

Deno.test("differences name the entity and the path", () => {
  const a = dumpOf([{ id: "crate", transform: { position: { x: 0, y: 0, z: 0 } } }]);
  const b = dumpOf([
    { id: "crate", transform: { position: { x: 2, y: 0, z: 0 } } },
    { id: "~4", transform: {} },
  ]);
  assert(!equalWorldDumps(a, b));
  assertEquals(describeWorldDumpDifferences(a, b), [
    'entity "crate".transform.position.x: 0 vs 2',
    "entity #0: only in the second dump",
  ]);
  assertEquals(describeWorldDumpDifferences(a, b, 1).length, 1);
});

Deno.test("uid-less references compare by dump position; tick is ignored", () => {
  const a = dumpOf([
    { id: "~3", transform: {} },
    { id: "~7", camera: { follow: "~3" } },
  ], 10);
  const b = dumpOf([
    { id: "~12", transform: {} },
    { id: "~15", camera: { follow: "~12" } },
  ], 99);
  assert(equalWorldDumps(a, b));
  const c = dumpOf([
    { id: "~12", transform: {} },
    { id: "~15", camera: { follow: "~15" } },
  ]);
  assertEquals(describeWorldDumpDifferences(a, c), ['entity #1.camera.follow: "#0" vs "#1"']);
});

Deno.test("-0 positions are compared through negativeZero, by entity", () => {
  const a = { ...dumpOf([{ id: "b", transform: {} }, { id: "a", transform: {} }]) };
  const withZero = { ...a, negativeZero: ["entities[1].transform.position.x"] };
  const reordered = {
    ...dumpOf([{ id: "a", transform: {} }, { id: "b", transform: {} }]),
    negativeZero: ["entities[0].transform.position.x"],
  };
  assert(!equalWorldDumps(a, withZero));
  assert(equalWorldDumps(withZero, reordered));
});
