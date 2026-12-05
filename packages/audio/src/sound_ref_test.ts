/**
 * Sound Reference parsing (M14 contract §4.1, ADR 0094): the three forms and TAE9802.
 *
 * @module
 */

import { assertEquals, assertStringIncludes, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { isSoundRef, parseSoundRef, tryParseSoundRef } from "./sound_ref.ts";

Deno.test("the three forms parse", () => {
  assertEquals(parseSoundRef("audio.garden-music"), { kind: "asset", id: "audio.garden-music" });
  assertEquals(parseSoundRef("sfx.boing"), { kind: "sfx", preset: "boing" });
  assertEquals(parseSoundRef("sfx.plasticClick"), { kind: "sfx", preset: "plasticClick" });
  assertEquals(parseSoundRef("feel.jump"), { kind: "feel", role: "jump" });
  assertEquals(parseSoundRef("feel.uiConfirm"), { kind: "feel", role: "uiConfirm" });
});

Deno.test("anything else is not a Sound Reference", () => {
  for (
    const bad of [
      "",
      "boing",
      "sfx.",
      "sfx.Boing",
      "sfx.boing-2",
      `sfx.${"a".repeat(49)}`,
      "feel.dance",
      "audio.",
      "audio.Garden",
      "audio.garden--music",
      "mesh.garden",
      `audio.${"a".repeat(91)}`,
    ]
  ) {
    assertEquals(tryParseSoundRef(bad), null, bad);
    assertEquals(isSoundRef(bad), false, bad);
  }
  assertEquals(isSoundRef(`sfx.${"a".repeat(48)}`), true);
});

Deno.test("parseSoundRef fails with TAE9802 naming the three forms", () => {
  const error = assertThrows(() => parseSoundRef("boing", "audioSource.sound"));
  assertEquals(isToyArtError(error) && error.code, "TAE9802");
  const message = String((error as Error).message);
  assertStringIncludes(message, "audioSource.sound");
  assertStringIncludes(message, "audio.<name>");
  assertStringIncludes(message, "sfx.<presetName>");
  assertStringIncludes(message, "feel.<role>");
});
