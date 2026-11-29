/**
 * Exit criterion 2, first half (WLD-04, D1, M04 §5.4, §17.2): every built-in Component survives
 * Entity → document → Entity for each serialization purpose, and a document's JSON and MessagePack
 * encodings decode to deep-equal values. The Components come from a default Game's registry, so a
 * new built-in Component is covered without editing this test; `sampleData` gives every field a
 * seeded, mostly non-default value (some `-0`), and the test fails when it cannot.
 *
 * - `dump` and `save`: `dumpWorld` → canonical JSON → `loadWorldDump` into a fresh Game gives an
 *   equal State Hash over the Components the purpose writes (`-0` kept through `negativeZero`), and
 *   dumping the fresh Game again gives the same document.
 * - `authored`: `serializeEntities` → `spawnEntityDocuments` → `serializeEntities` is stable.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import {
  decodeDocumentBinary,
  type DocumentEnvelope,
  encodeDocumentBinary,
  formatDocument,
} from "@toyart/assets";
import {
  applyHierarchy,
  type ComponentName,
  type RegisteredComponent,
  type World,
} from "@toyart/core";
import { sampleData } from "@toyart/core/testing";
import {
  dumpWorld,
  loadWorldDump,
  serializeEntities,
  spawnEntityDocuments,
  type WorldDumpDocument,
} from "@toyart/world";
import { createGame, hashWorld, type HeadlessGame } from "../mod.ts";

/** Components that are not entry data: `uid` is written as the entry's `id`. */
const NOT_ENTRY_DATA = new Set(["uid"]);

/** A started headless Game (logs off: sample data names unknown Assets, layers and odd shapes). */
async function startedGame(): Promise<HeadlessGame> {
  const game = createGame({ headless: true, log: { "*": "off" } });
  await game.start();
  return game;
}

/** "characterController" -> "character-controller" (a valid Stable ID segment). */
function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).slice(0, 40);
}

/** Every registered Component that entries carry. */
function entryComponents(world: World): RegisteredComponent[] {
  return world.registry.components().filter((component) => !NOT_ENTRY_DATA.has(component.name));
}

/**
 * Spawn one Entity per Component (Stable ID = the kebab name) with sample data, all next to an
 * `anchor` Entity that every `entity` field points at. Returns the Component names.
 */
function spawnSamples(world: World): string[] {
  const anchor = world.spawn({ uid: { value: "anchor" }, transform: {} });
  const names: string[] = [];
  entryComponents(world).forEach((component, index) => {
    let data: Record<string, unknown>;
    try {
      data = sampleData(component.fields, 1000 + index, { entity: anchor.id });
    } catch (error) {
      throw new Error(`no sample data for Component "${component.name}": ${String(error)}`);
    }
    // Entities that are not saved or not spawned are skipping rules of their own (world tests);
    // here every sample Entity must come back.
    if (component.name === "persistence") Object.assign(data, { save: true, editorOnly: false });
    const spawn: Record<string, unknown> = { uid: { value: kebab(component.name) } };
    if (component.name !== "transform") spawn.transform = {};
    spawn[component.name] = data;
    try {
      world.spawn(spawn as never);
    } catch (error) {
      throw new Error(`Component "${component.name}" does not spawn its sample data: ${error}`);
    }
    names.push(component.name);
  });
  applyHierarchy(world); // parented transforms are derived, as loading derives them
  return names;
}

/** The Components a purpose writes (dump: all; save: persist; authored: authored). */
function writtenComponents(world: World, purpose: "dump" | "save"): ComponentName[] {
  return world.registry.components()
    .filter((component) => purpose === "dump" || component.persist)
    .map((component) => component.name as ComponentName);
}

/** JSON and MessagePack decode to the same value; returns the JSON value. */
function bothEncodings(document: WorldDumpDocument): WorldDumpDocument {
  const json = JSON.parse(formatDocument(document));
  const binary = decodeDocumentBinary(encodeDocumentBinary(document));
  assertEquals(binary, json, `${document.purpose}: MessagePack and JSON decode differently`);
  return json;
}

Deno.test("every built-in Component has sample data and spawns it", async () => {
  const game = await startedGame();
  try {
    const names = spawnSamples(game.world);
    assert(names.length > 40, `only ${names.length} Components`);
    for (const name of ["transform", "animator", "model", "levelPortal", "persistence"]) {
      assert(names.includes(name), `${name} is covered`);
    }
  } finally {
    game.stop();
  }
});

for (const purpose of ["dump", "save"] as const) {
  Deno.test(`${purpose}: JSON and MessagePack round trips of every built-in Component are equal`, async () => {
    const source = await startedGame();
    const target = await startedGame();
    try {
      spawnSamples(source.world);
      const document = dumpWorld(source.world, { purpose });
      assert(document.negativeZero.length > 0, "the sample data holds -0 values");
      const json = bothEncodings(document);
      loadWorldDump(target.world, json);
      const components = writtenComponents(source.world, purpose);
      assertEquals(
        hashWorld(target.world, { components }),
        hashWorld(source.world, { components }),
        `${purpose}: the State Hash over the written Components changed`,
      );
      const again = dumpWorld(target.world, { purpose });
      assertEquals(JSON.parse(formatDocument(again)).entities, json.entities);
    } finally {
      source.stop();
      target.stop();
    }
  });
}

/** Entity entries wrapped as a document envelope (the codecs take whole documents). */
function asDocument(entities: unknown): DocumentEnvelope {
  return { type: "probe", formatVersion: 1, entities } as DocumentEnvelope;
}

/** The entries of a JSON round trip and of a MessagePack round trip (asserted equal). */
function entriesThroughBothEncodings(entities: unknown): unknown {
  const json = JSON.parse(formatDocument(asDocument(entities))).entities;
  const binary = (decodeDocumentBinary(encodeDocumentBinary(asDocument(entities))) as unknown as {
    entities: unknown;
  }).entities;
  assertEquals(binary, json, "authored: MessagePack and JSON decode differently");
  return json;
}

Deno.test("authored: serialize → spawn → serialize is stable for every authored Component", async () => {
  const source = await startedGame();
  const target = await startedGame();
  try {
    spawnSamples(source.world);
    const first = serializeEntities(source.world, { purpose: "authored" });
    const entities = entriesThroughBothEncodings(first.entities) as typeof first.entities;
    spawnEntityDocuments(target.world, entities, {
      purpose: "authored",
      componentVersions: first.componentVersions,
    });
    const second = serializeEntities(target.world, { purpose: "authored" });
    assertEquals(entriesThroughBothEncodings(second.entities), entities);
  } finally {
    source.stop();
    target.stop();
  }
});
