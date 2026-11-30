/**
 * Style Preset documents (M08 §15.1): every `data.style-*` document of the manifest registers its
 * preset at start; a changed document registers again; anything else is ignored; problems are
 * logged, never thrown.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { AssetChange, AssetRegistry } from "@toyart/assets";
import { dioramaPreset, type StylePreset, type StyleRegistry } from "@toyart/style";
import { registerStyleDocuments, watchStyleDocuments } from "./style_documents.ts";

const warm = { ...structuredClone(dioramaPreset), id: "warm" } as StylePreset;

/** A registry fake: a manifest with these documents, plus onChange. */
function fakeAssets(documents: Record<string, unknown>) {
  const listeners = new Set<(change: AssetChange) => void>();
  const assets = {
    ready: Promise.resolve(),
    manifest: { ids: () => Object.keys(documents).sort() },
    document: (id: string) =>
      id in documents ? Promise.resolve(documents[id]) : Promise.reject(new Error(`unknown ${id}`)),
    onChange(listener: (change: AssetChange) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    assets: assets as unknown as AssetRegistry,
    change(change: AssetChange) {
      for (const listener of [...listeners]) listener(change);
    },
    listeners,
  };
}

/** A style registry fake recording registered preset ids. */
function fakeStyles() {
  const ids: string[] = [];
  const styles = {
    registerPreset: (preset: StylePreset) => void ids.push(preset.id),
  } as unknown as StyleRegistry;
  return { styles, ids };
}

Deno.test("start: every data.style-* document registers its preset by preset.id", async () => {
  const { assets } = fakeAssets({
    "data.style-warm": {
      type: "stylePreset",
      formatVersion: 1,
      id: "data.style-warm",
      preset: warm,
    },
    "data.balance": { type: "balance", formatVersion: 1, id: "data.balance" },
    "level.hello": { type: "level" },
  });
  const { styles, ids } = fakeStyles();
  await registerStyleDocuments(assets, styles);
  assertEquals(ids, ["warm"]);
});

Deno.test("a data.style-* document of another type is logged, not registered", async () => {
  const { assets } = fakeAssets({ "data.style-odd": { type: "balance", id: "data.style-odd" } });
  const { styles, ids } = fakeStyles();
  const logs = captureLogs();
  try {
    await registerStyleDocuments(assets, styles);
    assertEquals(logs.records.map((record) => record.level), ["warn"]);
  } finally {
    logs.dispose();
  }
  assertEquals(ids, []);
});

Deno.test("a changed or added data.style-* document registers again; removals and others do not", async () => {
  const fake = fakeAssets({
    "data.style-warm": { type: "stylePreset", id: "data.style-warm", preset: warm },
  });
  const { styles, ids } = fakeStyles();
  const unsubscribe = watchStyleDocuments(fake.assets, styles);
  fake.change({ id: "data.style-warm", kind: "changed", hash: "sha256-1" });
  fake.change({ id: "data.style-warm", kind: "removed", hash: null });
  fake.change({ id: "level.hello", kind: "changed", hash: "sha256-2" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assertEquals(ids, ["warm"]);
  unsubscribe();
  assertEquals(fake.listeners.size, 0);
});
