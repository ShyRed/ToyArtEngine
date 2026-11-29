/**
 * Spawning entity documents (WLD-04, CORE-12, D5, M04 §5.2, §5.4): two-pass references (forward
 * references included), local "~<n>" ids in machine-written documents, absolute "/<id>" references
 * into the live World, and every validation before anything spawns: TAE1001, TAE1003, TAE7201
 * (runtime Components, incomplete componentVersions), TAE7206 listing every unresolved path,
 * TAE1009 duplicates. Older Component versions migrate in "full" mode; inside a phase the spawn is
 * deferred; editor-only entries are skipped; `negativeZero` paths are restored.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  createGame,
  definePlugin,
  defineSystem,
  type EntityDocument,
  type ErrorCode,
  isToyArtError,
  ToyArtError,
} from "@toyart/engine";
import { moverPlugin } from "../test_support.ts";
import { spawnEntityDocuments } from "./spawn_entity_documents.ts";

/** A started headless Game with the test `worldMover` Component. */
async function game() {
  const result = createGame({ headless: true, plugins: [moverPlugin] });
  await result.start();
  return result;
}

/** Asserts a ToyArtError code and returns the error. */
function assertCode(fn: () => unknown, code: ErrorCode): ToyArtError {
  const error = assertThrows(fn, ToyArtError);
  assert(isToyArtError(error, code), `expected ${code}: ${error.message}`);
  return error;
}

const versions = { camera: 1, mesh: 1, worldMover: 2, parent: 1, persistence: 1, transform: 1 };

Deno.test("references resolve in two passes (forward references included); ids become uid", async () => {
  const g = await game();
  try {
    const entries = [
      { id: "camera", camera: { follow: "player" } },
      { id: "player", transform: { position: { x: 1, y: 2, z: 3 } } },
      { id: "hat", parent: { entity: "player", position: { x: 0, y: 1, z: 0 } }, transform: {} },
    ] as EntityDocument[];
    const ids = spawnEntityDocuments(g.world, entries, {
      purpose: "authored",
      componentVersions: versions,
    });
    const [camera, player, hat] = ids.map((id) => g.world.get(id!)!);
    assertEquals(camera.camera!.follow, player.id);
    assertEquals(hat.parent!.entity, player.id);
    assertEquals(hat.transform!.position, { x: 1, y: 3, z: 3 }, "applyHierarchy ran");
    assertEquals(g.world.resource("stableIds").get("hat"), hat.id);
  } finally {
    g.stop();
  }
});

Deno.test("save documents: ~<n> ids are local (no uid); /<id> and bare ids reach the live World", async () => {
  const g = await game();
  try {
    const live = g.world.spawn({ uid: { value: "door" }, transform: {} });
    const ids = spawnEntityDocuments(g.world, [
      { id: "~5", transform: {} },
      { id: "~9", camera: { follow: "~5" } },
      { id: "watcher", camera: { follow: "door" } },
      { id: "abs", camera: { follow: "/door" } },
    ] as EntityDocument[], { purpose: "save", componentVersions: versions });
    const [first, second, watcher, abs] = ids.map((id) => g.world.get(id!)!);
    assertEquals(first.uid, undefined);
    assertEquals(second.camera!.follow, first.id);
    assertEquals(watcher.camera!.follow, live.id);
    assertEquals(abs.camera!.follow, live.id);
    assertCode(
      () =>
        spawnEntityDocuments(g.world, [{ id: "x", camera: { follow: "~5" } }] as EntityDocument[], {
          purpose: "authored",
          componentVersions: versions,
        }),
      "TAE7206",
    );
  } finally {
    g.stop();
  }
});

Deno.test("validation runs before anything spawns: TAE1001, TAE1003, TAE7201, TAE7206, TAE1009", async () => {
  const g = await game();
  try {
    const before = g.world.size;
    const spawn = (
      entries: unknown[],
      purpose: "authored" | "save" = "authored",
      componentVersions: Record<string, number> = versions,
    ) =>
    () =>
      spawnEntityDocuments(g.world, entries as EntityDocument[], { purpose, componentVersions });
    const unknown = assertCode(
      spawn([{ id: "a", mesj: {} }], "authored", { ...versions, mesj: 1 }),
      "TAE1001",
    );
    assert(unknown.message.includes("mesh"));
    assertCode(spawn([{ id: "a", mesh: { shape: "blob" } }]), "TAE1003");
    assertCode(
      spawn([{ id: "a", characterState: {} }], "authored", { ...versions, characterState: 1 }),
      "TAE7201",
    );
    const lacks = assertCode(spawn([{ id: "a", light: {} }]), "TAE7201");
    assert(lacks.problems.some((p) => p.message.includes('componentVersions lacks "light"')));
    const refs = assertCode(
      spawn([
        { id: "a", camera: { follow: "nobody" } },
        { id: "b", camera: { follow: "noone" } },
      ]),
      "TAE7206",
    );
    assertEquals(refs.problems.map((p) => p.path), [
      "entities[0].camera.follow",
      "entities[1].camera.follow",
    ]);
    assertCode(spawn([{ id: "a", transform: {} }, { id: "a", transform: {} }]), "TAE1009");
    g.world.spawn({ uid: { value: "taken" } });
    assertCode(spawn([{ id: "taken", transform: {} }]), "TAE1009");
    assertCode(spawn([{ id: "Not An Id", transform: {} }]), "TAE1010");
    assertEquals(g.world.size, before + 1);
  } finally {
    g.stop();
  }
});

Deno.test("older Component versions migrate in full mode; editor-only entries are skipped; -0 restored", async () => {
  const g = await game();
  try {
    const ids = spawnEntityDocuments(g.world, [
      { id: "slow", worldMover: {} },
      { id: "fast", worldMover: { speed: 7 } },
      { id: "note", transform: {}, persistence: { editorOnly: true } },
      { id: "zero", transform: { position: { x: 0, y: 0, z: 0 } } },
    ] as unknown as EntityDocument[], {
      purpose: "save",
      componentVersions: { ...versions, worldMover: 1 },
      negativeZero: ["entities[3].transform.position.y"],
    });
    const moverOf = (index: number) =>
      (g.world.get(ids[index]!) as unknown as Record<string, unknown>).worldMover;
    assertEquals(moverOf(0), { maxSpeed: 3 });
    assertEquals(moverOf(1), { maxSpeed: 7 });
    assertEquals(ids[2], undefined);
    assert(Object.is(g.world.get(ids[3]!)!.transform!.position.y, -0));
  } finally {
    g.stop();
  }
});

Deno.test("inside a phase the spawn is deferred until the phase-end flush", async () => {
  let inside = -1;
  const g = createGame({
    headless: true,
    plugins: [definePlugin({
      name: "docSpawner",
      systems: {
        spawn: defineSystem({
          run(world) {
            if (inside !== -1) return;
            spawnEntityDocuments(world, [{ id: "late", transform: {} }] as EntityDocument[], {
              purpose: "authored",
              componentVersions: { transform: 1 },
            });
            inside = world.size;
          },
        }),
      },
    })],
  });
  await g.start();
  try {
    g.step(1);
    assertEquals(inside, 0);
    assert(g.world.resource("stableIds").get("late") !== undefined);
  } finally {
    g.stop();
  }
});
