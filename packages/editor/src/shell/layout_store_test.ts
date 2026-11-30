/**
 * The persisted shell layout (M08 §19): defaults without storage, a stored layout merged over the
 * defaults with sizes clamped, broken JSON ignored, and a throwing storage tolerated.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { DEFAULT_LAYOUT, LAYOUT_STORAGE_KEY, readLayout, writeLayout } from "./layout_store.ts";

function memory(): {
  store: Map<string, string>;
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
} {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
  };
}

Deno.test("read and write round trip; sizes clamp; bad data falls back", () => {
  const storage = memory();
  assertEquals(readLayout(null), DEFAULT_LAYOUT);
  assertEquals(readLayout(storage), DEFAULT_LAYOUT);
  writeLayout(storage, {
    ...DEFAULT_LAYOUT,
    left: { size: 5000, collapsed: true },
    panels: { inspector: false },
  });
  const read = readLayout(storage);
  assertEquals(read.left, { size: 900, collapsed: true });
  assertEquals(read.panels, { inspector: false });
  storage.store.set(LAYOUT_STORAGE_KEY, "{not json");
  assertEquals(readLayout(storage), DEFAULT_LAYOUT);
});

Deno.test("a throwing storage is ignored", () => {
  const broken = {
    getItem(): string | null {
      throw new Error("blocked");
    },
    setItem(): void {
      throw new Error("blocked");
    },
  };
  assertEquals(readLayout(broken), DEFAULT_LAYOUT);
  writeLayout(broken, DEFAULT_LAYOUT);
});
