/**
 * The `midi` loader (M15 contract §8.2): type "midi", the bytes kept as they are, nothing parsed.
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import type { AssetLoadContext, AssetManifestEntry } from "@toyart/assets";
import { getLogger } from "@toyart/core";
import { createMidiLoader } from "./midi_loader.ts";

const ENTRY: AssetManifestEntry = {
  type: "midi",
  file: "imported/midi.shop-tune.mid",
  hash: "sha256-a",
  size: 4,
  deps: [],
};

function loadContext(id: string): AssetLoadContext {
  return {
    id,
    acquire: () => {
      throw new Error("the midi loader acquires nothing");
    },
    log: getLogger("midi-test"),
  };
}

Deno.test("the midi loader has type midi and no file selection", () => {
  const loader = createMidiLoader();
  assertEquals(loader.type, "midi");
  assertEquals(loader.selectFile, undefined);
});

Deno.test("load keeps the bytes unparsed (even bytes that are no MIDI file)", async () => {
  const buffer = new Uint8Array([0x4d, 0x54, 0x68, 0x64]).buffer;
  const result = await createMidiLoader().load(ENTRY, buffer, loadContext("midi.shop-tune"));
  assertEquals(result.gpuBytes, 0);
  assertEquals(result.value.id, "midi.shop-tune");
  assertStrictEquals(result.value.bytes.buffer, buffer, "a view, not a copy");
  assertEquals([...result.value.bytes], [0x4d, 0x54, 0x68, 0x64]);
  const garbage = await createMidiLoader().load(ENTRY, new ArrayBuffer(2), loadContext("midi.x"));
  assertEquals(garbage.value.bytes.length, 2);
});

Deno.test("dispose is safe to call", async () => {
  const loader = createMidiLoader();
  const { value } = await loader.load(ENTRY, new ArrayBuffer(0), loadContext("midi.empty"));
  loader.dispose(value);
});
