/**
 * The dev content-change channel (AST-09, M04 §10.9), client half: subscribing to the Vite hot
 * channel, and applying a change to the registry (a document's new text reloads it in place without
 * a fetch; a configured manifest path is re-fetched as the live manifest).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createAssetRegistry } from "../registry/asset_registry.ts";
import { patchManifest } from "../registry/content_change.ts";
import { assetRegistrySeams } from "../registry/registry_seams.ts";
import {
  entryFor,
  manifestOf,
  memorySource,
  noteFormat,
  noteText,
} from "../registry/test_support.ts";
import { contentHash } from "../content_hash.ts";
import {
  connectContentChanges,
  CONTENT_CHANGED_EVENT,
  type ContentChange,
} from "./content_changes.ts";

Deno.test("connectContentChanges subscribes to the custom event and unsubscribes; no channel is a no-op", () => {
  const listeners = new Map<string, (data: ContentChange) => void>();
  const hot = {
    on: (event: string, listener: (data: ContentChange) => void) => listeners.set(event, listener),
    off: (event: string) => listeners.delete(event),
  };
  const seen: string[] = [];
  const stop = connectContentChanges(hot, (change) => seen.push(change.id));
  assertEquals([...listeners.keys()], [CONTENT_CHANGED_EVENT]);
  listeners.get(CONTENT_CHANGED_EVENT)?.({ id: "level.a", file: "a.level.json", hash: "h" });
  stop();
  assertEquals([seen, listeners.size], [["level.a"], 0]);
  connectContentChanges(undefined, () => {})();
  assertEquals(CONTENT_CHANGED_EVENT, "toyart:content-changed");
});

Deno.test("a changed document's text reloads the acquired document in place without a fetch", async () => {
  const before = noteText("data.hello", "before");
  const source = memorySource({ "notes/hello.note.json": before });
  const registry = createAssetRegistry({
    source,
    manifest: manifestOf({ "data.hello": await entryFor("data", "notes/hello.note.json", before) }),
  });
  registry.formats.register(noteFormat);
  const handle = registry.acquire<{ text: string }>("data.hello");
  await handle.ready;
  const changes: string[] = [];
  registry.onChange((change) =>
    changes.push(
      `${change.kind}:${
        registry.loadedDocument<{ type: string; formatVersion: number; text: string }>("data.hello")
          ?.text
      }`,
    )
  );
  const after = noteText("data.hello", "after");
  await assetRegistrySeams(registry).applyContentChange({
    id: "data.hello",
    file: "notes/hello.note.json",
    hash: await contentHash(new TextEncoder().encode(after)),
    text: after,
  });
  assertEquals([handle.value?.text, handle.version], ["after", 2]);
  assertEquals(changes, ["changed:after"]);
  assertEquals(source.fetched, ["notes/hello.note.json"]); // only the first load fetched
  handle.release();
});

Deno.test("with a manifest path, a change re-fetches the live manifest (new documents appear)", async () => {
  const text = noteText("data.new", "fresh");
  const entry = await entryFor("data", "notes/new.note.json", text);
  const source = memorySource({ "assets.manifest.json": JSON.stringify(manifestOf({})) });
  const registry = createAssetRegistry({ source, manifest: "assets.manifest.json" });
  registry.formats.register(noteFormat);
  await registry.ready;
  source.files.set(
    "assets.manifest.json",
    new TextEncoder().encode(JSON.stringify(manifestOf({ "data.new": entry }))),
  );
  const added: string[] = [];
  registry.onChange((change) => added.push(`${change.kind}:${change.id}`));
  await assetRegistrySeams(registry).applyContentChange({
    id: "data.new",
    file: entry.file,
    hash: entry.hash,
    text,
  });
  assertEquals(added, ["added:data.new"]);
  assertEquals(
    (await registry.document<{ type: string; formatVersion: number; text: string }>("data.new"))
      .text,
    "fresh",
  );
});

Deno.test("patchManifest updates, adds (documents with text) and removes one entry", async () => {
  const entry = await entryFor("level", "levels/a.level.json", "{}");
  const manifest = manifestOf({ "level.a": entry });
  const updated = patchManifest(manifest, {
    id: "level.a",
    file: entry.file,
    hash: "sha256-x",
    text: "{ }",
  });
  assertEquals([updated?.assets["level.a"].hash, updated?.assets["level.a"].size], ["sha256-x", 3]);
  const added = patchManifest(manifest, {
    id: "level.b",
    file: "levels/b.level.json",
    hash: "h",
    text: "{}",
  });
  assertEquals(added?.assets["level.b"].deps, []);
  assertEquals(
    patchManifest(manifest, { id: "mesh.new", file: "imported/x.glb", hash: "h" }),
    null,
  );
  assertEquals(
    Object.keys(
      patchManifest(manifest, { id: "level.a", file: entry.file, hash: "h", removed: true })
        ?.assets ?? {},
    ),
    [],
  );
});
