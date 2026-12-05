/**
 * The committed SFX Preset hash fixture that `audio.e2e.ts` compares the browser's worklet renders
 * with is current: it equals a fresh Deno render of every shipped preset (M14 §19.1 row 3).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import { computeSfxPresetHashes, readSfxPresetHashes } from "./sfx_preset_hashes.ts";

Deno.test("sfx_preset_hashes.json equals a fresh render of every shipped preset (regenerate: deno run -A apps/sandbox/e2e/sfx_preset_hashes.ts)", async () => {
  const committed = await readSfxPresetHashes();
  assertEquals(committed, computeSfxPresetHashes());
  assertEquals(Object.keys(committed.presets).length, Object.keys(SHIPPED_SFX_PRESETS).length);
  assertEquals(Object.keys(committed.presets).length, 16);
});
