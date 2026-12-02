/**
 * The document step of `assets:import` (M04 §11.2 step 6; AST-07, AST-08, AST-16, D8, D13):
 * manifest entries with `deps`/`links` from the schema walk, `formerIds` as aliases (TAE7013),
 * canonical rewrites hashed as written, `--migrate` (format versions, Component versions, former
 * IDs), TAE7005/TAE7106, and the cross-document check failing with one TAE7108 that lists every
 * problem: a removed Prefab child named in a Level's `$overrides`, a removed Prefab still
 * instanced, a missing link, an unknown Level Script and a Prefab cycle.
 *
 * @module
 */

import { assert, assertEquals, assertStringIncludes } from "@std/assert";
import { type AssetManifestEntry, formatDocument } from "@toyart/assets";
import { defineComponent, definePlugin, field } from "@toyart/core";
import { defineProject, type ProjectDefinition } from "@toyart/engine";
import { sha256 } from "./content_files.ts";
import {
  type DocumentImportOptions,
  type DocumentImportResult,
  type DocumentSource,
  importDocuments,
} from "./import_documents.ts";

/** A version 2 Component (the §16.4 shape) so `--migrate` has a Component migration to run. */
const Spinner = defineComponent("fixtureSpinner", {
  doc: "Spins the Entity (test fixture).",
  version: 2,
  migrations: [{
    from: 1,
    doc: "rate became turnsPerS.",
    moves: { rate: "turnsPerS" },
    migrate: ({ rate, ...rest }) => (rate === undefined ? rest : { ...rest, turnsPerS: rate }),
  }],
  fields: { turnsPerS: field.number({ default: 1, min: 0, unit: "deg/s" }) },
});

declare module "@toyart/core" {
  interface ComponentTypes {
    fixtureSpinner: { turnsPerS: number };
  }
}

const project: ProjectDefinition = defineProject({
  name: "fixture",
  projectUrl: new URL("./fixture/toyart.project.ts", import.meta.url).href,
  plugins: [definePlugin({
    name: "fixture",
    doc: "Test fixture Components.",
    components: [Spinner],
  })],
  levelScripts: { openDoors: () => {} },
});

const MESH: AssetManifestEntry = {
  type: "mesh",
  file: "imported/mesh.toy.glb",
  hash: `sha256-${"0".repeat(64)}`,
  size: 1,
  deps: [],
};

const crate = {
  type: "prefab",
  formatVersion: 1,
  id: "prefab.crate",
  formerIds: ["prefab.old-crate"],
  componentVersions: { mesh: 1, parent: 1, transform: 1 },
  entities: [
    { id: "root", transform: {} },
    { id: "lid", parent: { entity: "root" }, mesh: { color: "ink" }, transform: {} },
  ],
};

const room = {
  type: "level",
  formatVersion: 4,
  id: "level.room",
  name: "room",
  script: "openDoors",
  componentVersions: { levelPortal: 1, mesh: 1, model: 1, transform: 1 },
  entities: [
    {
      id: "crate-1",
      $prefab: "prefab.crate",
      transform: {},
      $overrides: { lid: { mesh: { color: "collectible" } } },
    },
    { id: "toy", transform: {}, model: { asset: "mesh.toy" } },
    { id: "door", transform: {}, levelPortal: { level: "level.hall" } },
  ],
};

const hall = {
  type: "level",
  formatVersion: 4,
  id: "level.hall",
  name: "hall",
  componentVersions: {},
  entities: [],
};

const graph = {
  type: "animationGraph",
  formatVersion: 1,
  id: "anim.toy",
  model: "mesh.toy",
  params: {},
  layers: [{ name: "base", entry: "idle", states: { idle: { clip: "idle" } } }],
};

/** A canonical source file of `value` at `file`. */
function source(file: string, value: unknown): DocumentSource {
  return { file, text: formatDocument(value as never) };
}

const validDocuments: DocumentSource[] = [
  source("anims/toy.animgraph.json", graph),
  source("levels/hall.level.json", hall),
  source("levels/room.level.json", room),
  source("prefabs/crate.prefab.json", crate),
];

function run(
  documents: readonly DocumentSource[],
  options: Partial<DocumentImportOptions> = {},
): Promise<DocumentImportResult> {
  return importDocuments({
    project,
    documents,
    binaryEntries: { "mesh.toy": MESH },
    migrate: false,
    check: false,
    ...options,
  });
}

/** Codes of the problems of the one TAE7108 error (asserting there is exactly one error). */
function crossCheckProblems(result: DocumentImportResult) {
  assertEquals(result.errors.map((error) => error.code), ["TAE7108"]);
  return result.errors[0].problems;
}

Deno.test("documents become manifest entries with deps, links, aliases and the hash of their text", async () => {
  const result = await run(validDocuments);
  assertEquals(result.errors, []);
  assertEquals(result.warnings, []);
  assertEquals(result.rewrites, []);
  assertEquals(Object.keys(result.entries).sort(), [
    "anim.toy",
    "level.hall",
    "level.room",
    "prefab.crate",
  ]);
  const roomEntry = result.entries["level.room"];
  assertEquals(roomEntry.type, "level");
  assertEquals(roomEntry.file, "levels/room.level.json");
  assertEquals(roomEntry.deps, ["mesh.toy", "prefab.crate"]);
  assertEquals(roomEntry.links, ["level.hall"]);
  const text = validDocuments[2].text;
  const bytes = new TextEncoder().encode(text);
  assertEquals([roomEntry.hash, roomEntry.size], [await sha256(bytes), bytes.length]);
  assertEquals(result.entries["anim.toy"].deps, ["mesh.toy"]);
  assertEquals(result.entries["prefab.crate"].aliases, ["prefab.old-crate"]);
  assertEquals(result.entries["prefab.crate"].deps, []);
  assertEquals(result.entries["level.hall"].links, undefined);
});

Deno.test("a non-canonical file is rewritten canonically and hashed as written", async () => {
  const messy = { file: "levels/hall.level.json", text: JSON.stringify(hall) };
  const result = await run([messy]);
  assertEquals(result.errors, []);
  assertEquals(result.rewrites, [{ file: messy.file, text: formatDocument(hall as never) }]);
  const bytes = new TextEncoder().encode(result.rewrites[0].text);
  assertEquals(result.entries["level.hall"].hash, await sha256(bytes));
});

Deno.test("an ID of the wrong type is TAE7005; an unregistered JSON file is skipped with TAE7106", async () => {
  const result = await run([
    source("levels/odd.level.json", { ...hall, id: "prefab.hall" }),
    source("notes/readme.json", { hello: "world" }),
  ]);
  assertEquals(result.errors.map((error) => error.code), ["TAE7005"]);
  assertEquals(result.warnings.map((warning) => warning.code), ["TAE7106"]);
  assertEquals(result.entries, {});
});

Deno.test("an invalid document fails with its load error and does not cascade into TAE7108", async () => {
  const result = await run([
    source("levels/room.level.json", room),
    source("levels/hall.level.json", { ...hall, unknownKey: 1 }),
    source("prefabs/crate.prefab.json", crate),
  ]);
  assertEquals(result.errors.map((error) => error.code), ["TAE7201"]);
});

Deno.test("cross-document check: a removed Prefab child named in a Level's $overrides is TAE7108 (TAE7407)", async () => {
  const withoutLid = { ...crate, entities: [crate.entities[0]] };
  const result = await run([
    ...validDocuments.filter((document) => !document.file.startsWith("prefabs/")),
    source("prefabs/crate.prefab.json", withoutLid),
  ]);
  const problems = crossCheckProblems(result);
  assertEquals(problems.length, 1);
  assertEquals(problems[0].path, "levels/room.level.json: entities[0].$overrides.lid");
  assertStringIncludes(problems[0].message, "TAE7407");
  assertStringIncludes(result.errors[0].message, 'Project "fixture"');
});

Deno.test("cross-document check: a removed Prefab still instanced and a missing link are TAE7108", async () => {
  const result = await run(
    validDocuments.filter((document) =>
      !document.file.startsWith("prefabs/") && document.file !== "levels/hall.level.json"
    ),
  );
  const problems = crossCheckProblems(result);
  assertEquals(problems.map((problem) => problem.path), [
    "levels/room.level.json: entities[0].$prefab",
    "levels/room.level.json: entities[2].levelPortal.level",
  ]);
  assertStringIncludes(problems[0].message, 'TAE7001: missing dependency "prefab.crate"');
  assertStringIncludes(problems[1].message, 'TAE7001: missing link "level.hall"');
});

Deno.test("cross-document check: unknown Level Script, Prefab cycle and missing mesh are all listed", async () => {
  const loopA = {
    ...crate,
    id: "prefab.loop-a",
    formerIds: undefined,
    entities: [{ id: "root", transform: {} }, {
      id: "b",
      $prefab: "prefab.loop-b",
      parent: { entity: "root" },
    }],
  };
  const loopB = {
    ...loopA,
    id: "prefab.loop-b",
    entities: [{ id: "root", $prefab: "prefab.loop-a" }],
  };
  const result = await importDocuments({
    project,
    documents: [
      source("anims/toy.animgraph.json", graph),
      source("levels/hall.level.json", { ...hall, script: "openDoorz" }),
      source("prefabs/loop-a.prefab.json", loopA),
      source("prefabs/loop-b.prefab.json", loopB),
    ],
    binaryEntries: {},
    migrate: false,
    check: true,
  });
  const messages = crossCheckProblems(result).map((problem) =>
    `${problem.path} ${problem.message}`
  );
  assert(
    messages.some((m) => m.startsWith("anims/toy.animgraph.json: model TAE7001")),
    messages.join("\n"),
  );
  assert(messages.some((m) => m.startsWith("levels/hall.level.json") && m.includes("TAE7303")));
  assert(messages.some((m) => m.startsWith("prefabs/loop-a.prefab.json") && m.includes("TAE7403")));
  assert(messages.some((m) => m.startsWith("prefabs/loop-b.prefab.json") && m.includes("TAE7403")));
});

Deno.test("a reference written with a former ID warns TAE7013; --migrate rewrites it to the current ID", async () => {
  const oldRoom = {
    ...room,
    entities: room.entities.map((entry) =>
      "$prefab" in entry ? { ...entry, $prefab: "prefab.old-crate" } : entry
    ),
  };
  const documents = [
    ...validDocuments.slice(0, 2),
    source("levels/room.level.json", oldRoom),
    validDocuments[3],
  ];
  const plain = await run(documents);
  assertEquals(plain.errors, []);
  assertEquals(plain.warnings.map((warning) => warning.code), ["TAE7013"]);
  assertStringIncludes(plain.warnings[0].message, "levels/room.level.json");
  assertEquals(plain.rewrites, []);

  const migrated = await run(documents, { migrate: true });
  assertEquals([migrated.errors, migrated.warnings], [[], []]);
  assertEquals(migrated.rewrites.map((rewrite) => rewrite.file), ["levels/room.level.json"]);
  assertEquals(migrated.rewrites[0].text, validDocuments[2].text);
  assertEquals(migrated.entries["level.room"].deps, ["mesh.toy", "prefab.crate"]);
});

Deno.test("an older formatVersion warns without --migrate; --migrate writes the current format and Component versions", async () => {
  const v1 = {
    type: "level",
    formatVersion: 1,
    name: "attic",
    perspective: "full3d",
    entities: [{ transform: {}, fixtureSpinner: { rate: 2 } }],
  };
  const file = "levels/attic.level.json";
  const v1Text = formatDocument(v1 as never);
  const plain = await run([{ file, text: v1Text }]);
  assertEquals(plain.errors, []);
  assertEquals(plain.warnings.map((warning) => warning.code), ["TAE7105"]);
  assertStringIncludes(plain.warnings[0].message, "--migrate");
  assertEquals(plain.rewrites, []);

  const migrated = await run([{ file, text: v1Text }], { migrate: true });
  assertEquals([migrated.errors, migrated.warnings], [[], []]);
  const written = JSON.parse(migrated.rewrites[0].text);
  assertEquals(written.formatVersion, 4);
  assertEquals(written.componentVersions.fixtureSpinner, 2);
  const spinner = written.entities.find((entry: Record<string, unknown>) =>
    "fixtureSpinner" in entry
  );
  assertEquals(spinner.fixtureSpinner, { turnsPerS: 2 });
  assertEquals(migrated.rewrites[0].text, formatDocument(written));
  const again = await run(migrated.rewrites, { migrate: true });
  assertEquals([again.errors, again.warnings, again.rewrites], [[], [], []]);
});
