/**
 * Component blobs (M09 contract §10.4, §15.2 C2): document-form encoding with Entity references as
 * Stable IDs, decoding with references resolved (unknown ones null), the size limit, data that is
 * not plain, and the TAE8109 warning once per Component and Entity.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { captureLogs, createSimulation, defineComponent, definePlugin, field } from "@toyart/core";
import { MessagePackWriter } from "../wire/msgpack_writer.ts";
import { decodeComponentBlob, encodeComponentBlob, equalBytes } from "./component_blobs.ts";
import {
  blobBytes,
  componentsOf,
  createReplicationTestGame,
  spawnLocalPlayer,
} from "./testing_world.ts";

const Note = defineComponent("blobNote", {
  doc: "Test Component with a reference and a list.",
  fields: {
    text: field.string({ maxLength: 4000 }),
    target: field.entity(),
    steps: field.list(field.integer(), { maxLength: 16 }),
  },
});

function noteWorld() {
  return createSimulation({ plugins: [definePlugin({ name: "blobTest", components: [Note] })] })
    .world;
}

Deno.test("a blob round-trips with Entity references as Stable IDs", () => {
  const world = noteWorld();
  const target = world.spawn({ uid: { value: "crate-1" }, transform: {} });
  const component = world.registry.component("blobNote")!;
  const writer = new MessagePackWriter();
  const bytes = encodeComponentBlob(
    world,
    component,
    { text: "hi", target: target.id, steps: [1, 2] },
    writer,
    4096,
  );
  assert(bytes instanceof Uint8Array, String(bytes));
  assert(equalBytes(bytes, blobBytes({ text: "hi", target: "crate-1", steps: [1, 2] })));
  const decoded = decodeComponentBlob(world, component, bytes.slice());
  assertEquals(decoded, { text: "hi", target: target.id, steps: [1, 2] });
});

Deno.test("unknown references decode as null and missing fields as defaults", () => {
  const world = noteWorld();
  const component = world.registry.component("blobNote")!;
  const decoded = decodeComponentBlob(world, component, blobBytes({ target: "nobody" }));
  assertEquals(decoded, { text: "", target: null, steps: [] });
});

Deno.test("blobs over maxComponentBytes, invalid data and bad bytes are refused with a reason", () => {
  const world = noteWorld();
  const component = world.registry.component("blobNote")!;
  const writer = new MessagePackWriter();
  const big = encodeComponentBlob(world, component, { text: "x".repeat(200) }, writer, 64);
  assertEquals(typeof big, "string");
  assertStringIncludes(big as string, "maxComponentBytes (64)");
  const invalid = encodeComponentBlob(world, component, { text: "a", steps: [NaN] }, writer, 4096);
  assertEquals(typeof invalid, "string");
  assertEquals(typeof decodeComponentBlob(world, component, new Uint8Array([0xc1])), "string");
  assertEquals(typeof decodeComponentBlob(world, component, blobBytes({ text: 5 })), "string");
});

Deno.test("an owned blob that cannot be replicated is skipped with TAE8109 once", async () => {
  const game = await createReplicationTestGame();
  const logs = captureLogs();
  try {
    const { world, client, simulation } = game;
    const player = spawnLocalPlayer(world);
    client.enterRoom();
    client.connectNow({ maxComponentBytes: 40 }); // toyBadge fits, characterState does not
    simulation.step(9);
    const warnings = logs.records.filter((record) => record.code === "TAE8109");
    assertEquals(warnings.length, 1);
    assertStringIncludes(warnings[0].message, "characterState");
    const names = client.ownedUpdates().flatMap((update) =>
      update.entities[0].components.map((blob) => client.components.nameOf(blob.componentId))
    );
    assertEquals(names, ["toyBadge"]);
    assert(componentsOf(world, player).characterState !== undefined);
  } finally {
    logs.dispose();
    game.dispose();
  }
});
