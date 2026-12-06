/**
 * The document step imports the Gameplay Kit's documents (M16 §13.1, §15.1): `*.dialogue.json`
 * and `*.transformation.json` become `dialogue` and `worldTransformation` manifest entries, and an
 * invalid one fails with its path.
 *
 * @module
 */

import { assertEquals, assertStringIncludes } from "@std/assert";
import { formatDocument } from "@toyart/assets";
import { defineProject } from "@toyart/engine";
import { type DocumentSource, importDocuments } from "./import_documents.ts";

const project = defineProject({
  name: "kit-fixture",
  projectUrl: new URL("./fixture/toyart.project.ts", import.meta.url).href,
});

const gardener = {
  type: "dialogue",
  formatVersion: 1,
  id: "dialogue.gardener",
  start: "hello",
  nodes: [{ id: "hello", textKey: "dialogue.gardener.hello", next: null }],
};

const spring = {
  type: "worldTransformation",
  formatVersion: 1,
  id: "transformation.spring",
  flag: "springArrived",
  stages: [{ id: "start", atS: 0, signals: { gardenOpen: true } }],
};

function source(file: string, value: unknown): DocumentSource {
  return { file, text: formatDocument(value as never) };
}

function run(documents: readonly DocumentSource[]) {
  return importDocuments({ project, documents, binaryEntries: {}, migrate: false, check: false });
}

Deno.test("dialogues and World Transformations become manifest entries", async () => {
  const result = await run([
    source("dialogues/gardener.dialogue.json", gardener),
    source("transformations/spring.transformation.json", spring),
  ]);
  assertEquals(result.errors, []);
  assertEquals(result.warnings, []);
  assertEquals(result.entries["dialogue.gardener"].type, "dialogue");
  assertEquals(result.entries["transformation.spring"].type, "worldTransformation");
  assertEquals(
    result.entries["transformation.spring"].file,
    "transformations/spring.transformation.json",
  );
});

Deno.test("an invalid dialogue fails the import with the path of the problem", async () => {
  const broken = { ...gardener, nodes: [{ ...gardener.nodes[0], next: "nowhere" }] };
  const result = await run([source("dialogues/gardener.dialogue.json", broken)]);
  assertEquals(result.errors.map((error) => error.code), ["TAE7201"]);
  assertStringIncludes(result.errors[0].message, "nodes[0].next");
});
