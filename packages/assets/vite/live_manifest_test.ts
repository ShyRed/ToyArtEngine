/**
 * The dev live manifest (AST-09, M04 §10.9): documents under the content root are hashed on the fly
 * and merged over the committed manifest; unchanged documents keep their committed entry; new and
 * edited ones get schema-free references; committed links stay links; excluded folders are skipped.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { contentHash } from "../src/content_hash.ts";
import type { AssetManifestDocument } from "../src/manifest/manifest_format.ts";
import { joinPath, relativeToRoot, toPosixPath } from "./content_paths.ts";
import {
  documentReferences,
  listDocumentFiles,
  mergeLiveManifest,
  readLiveDocument,
  scanLiveDocuments,
} from "./live_manifest.ts";

const encode = (text: string) => new TextEncoder().encode(text);

/** A level document text. */
function levelText(id: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: "level", formatVersion: 2, id, ...extra });
}

/** A temp content root with the given files. */
async function contentRoot(files: Record<string, string>): Promise<string> {
  const root = toPosixPath(await Deno.makeTempDir({ prefix: "toyart-live-" }));
  for (const [file, text] of Object.entries(files)) {
    const path = joinPath(root, file);
    await Deno.mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
    await Deno.writeTextFile(path, text);
  }
  return root;
}

Deno.test("documentReferences: every Asset ID string except the envelope's id, formerIds and $schema", () => {
  assertEquals(
    documentReferences({
      $schema: "level.schema.json",
      id: "level.demo",
      formerIds: ["level.old"],
      entities: [
        { id: "crate-1", $prefab: "prefab.toy-crate", model: { asset: "mesh.crate" } },
        { id: "portal", levelPortal: { level: "level.shelf-one" } },
        { id: "self", note: "level.demo" },
      ],
    }),
    ["level.shelf-one", "mesh.crate", "prefab.toy-crate"],
  );
});

Deno.test("readLiveDocument: hash, size, references; unparseable text keeps the known ID; non-documents are null", async () => {
  const text = levelText("level.a", {
    formerIds: ["level.z", "level.y"],
    entities: [{ $prefab: "prefab.p" }],
  });
  const document = await readLiveDocument("levels/a.level.json", encode(text), undefined);
  assertEquals(document?.hash, await contentHash(encode(text)));
  assertEquals([document?.size, document?.formerIds, document?.references], [
    encode(text).byteLength,
    ["level.y", "level.z"],
    ["prefab.p"],
  ]);
  const broken = await readLiveDocument("levels/a.level.json", encode('{"type": "lev'), "level.a");
  assertEquals([broken?.id, broken?.references], ["level.a", []]);
  assertEquals(await readLiveDocument("levels/a.level.json", encode("{ broken"), undefined), null);
  assertEquals(await readLiveDocument("x.json", encode('{"id":"mesh.x"}'), undefined), null);
  assertEquals(await readLiveDocument("x.json", encode('{"name":"no id"}'), undefined), null);
});

Deno.test("readLiveDocument: a Level v1 (no id) keeps the ID the committed manifest gives its file", async () => {
  const bytes = await Deno.readFile(
    new URL("../../world/testdata/level-v1.level.json", import.meta.url),
  );
  assertEquals(await readLiveDocument("levels/shelf-one.level.json", bytes, undefined), null);
  const document = await readLiveDocument("levels/shelf-one.level.json", bytes, "level.shelf-one");
  assertEquals(document?.id, "level.shelf-one");
});

Deno.test("scanning skips source/, imported/, schemas/, sidecars, the manifest and unusable names", async () => {
  const root = await contentRoot({
    "levels/a.level.json": levelText("level.a"),
    "prefabs/p.prefab.json": JSON.stringify({ type: "prefab", formatVersion: 1, id: "prefab.p" }),
    "source/toy.glb.asset.json": '{"type":"assetSidecar","formatVersion":1,"asset":"mesh.toy"}',
    "source/x.level.json": levelText("level.x"),
    "imported/y.level.json": levelText("level.y"),
    "schemas/level.schema.json": "{}",
    "assets.manifest.json": "{}",
    "levels/Bad Name.level.json": levelText("level.bad"),
  });
  try {
    const skipped: string[] = [];
    assertEquals(await listDocumentFiles(root, skipped), [
      "levels/a.level.json",
      "prefabs/p.prefab.json",
    ]);
    assertEquals(skipped, ["levels/Bad Name.level.json"]);
    const documents = await scanLiveDocuments(root);
    assertEquals(documents.map((document) => document.id), ["level.a", "prefab.p"]);
  } finally {
    await Deno.remove(root, { recursive: true });
  }
});

Deno.test("mergeLiveManifest: unchanged documents keep their entry; edits get new hashes; links stay links", async () => {
  const unchanged = levelText("level.a");
  const edited = levelText("level.b", {
    entities: [{ $prefab: "prefab.p" }, { portal: "level.a" }],
  });
  const hashA = await contentHash(encode(unchanged));
  const committed: AssetManifestDocument = {
    type: "assetManifest",
    formatVersion: 3,
    importer: 1,
    assets: {
      "level.a": {
        type: "level",
        file: "levels/a.level.json",
        hash: hashA,
        size: 9,
        deps: ["mesh.from-import"],
      },
      "level.b": {
        type: "level",
        file: "levels/b.level.json",
        hash: hashA,
        size: 1,
        deps: [],
        links: ["level.a"],
      },
      "level.gone": {
        type: "level",
        file: "levels/gone.level.json",
        hash: hashA,
        size: 1,
        deps: [],
      },
      "mesh.toy": { type: "mesh", file: "imported/mesh.toy.glb", hash: hashA, size: 3, deps: [] },
    },
  };
  const documents = [
    await readLiveDocument("levels/a.level.json", encode(unchanged), undefined),
    await readLiveDocument("levels/b.level.json", encode(edited), undefined),
    await readLiveDocument("levels/c.level.json", encode(levelText("level.c")), undefined),
  ].filter((document) => document !== null);
  const live = mergeLiveManifest(
    committed,
    documents,
    new Map([["imported/mesh.toy.glb", { hash: "sha256-new", size: 4 }]]),
  );
  assertEquals(Object.keys(live.assets), ["level.a", "level.b", "level.c", "mesh.toy"]);
  assertEquals(live.assets["level.a"], committed.assets["level.a"]); // importer deps kept
  assertEquals(live.assets["level.b"].deps, ["prefab.p"]);
  assertEquals(live.assets["level.b"].links, ["level.a"]);
  assert(live.assets["level.b"].hash !== hashA);
  assertEquals([live.assets["mesh.toy"].hash, live.assets["mesh.toy"].size], ["sha256-new", 4]);
});

Deno.test("relativeToRoot normalizes Windows backslashes and drive-letter case", () => {
  assertEquals(
    relativeToRoot("D:/app/content", "d:\\app\\content\\levels\\a.level.json"),
    "levels/a.level.json",
  );
  assertEquals(relativeToRoot("/app/content", "/app/contents/a.json"), null);
  assertEquals(relativeToRoot("/app/content", "/app/content"), null);
});
