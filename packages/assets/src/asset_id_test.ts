/**
 * Asset IDs (AST-01, M04 §10.1): the pattern, the type prefixes, `asset()` (TAE7002 with a
 * suggestion) and the IDs derived from source file names.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import {
  asset,
  ASSET_EXTENSIONS,
  ASSET_ID_PREFIX,
  ASSET_TYPES,
  assetIdFromFile,
  assetTypeOf,
  isAssetId,
} from "./asset_id.ts";

Deno.test("isAssetId: <prefix>.<kebab-name>, at most 96 characters", () => {
  for (
    const id of [
      "mesh.toy-car",
      "texture.felt-dots",
      "level.shelf-one",
      "anim.windup-toy",
      "data.x1",
    ]
  ) {
    assert(isAssetId(id), id);
  }
  for (
    const id of [
      "Mesh.toy",
      "mesh.Toy",
      "mesh.toy--car",
      "mesh.",
      "model.toy",
      "mesh.toy-",
      "mesh/toy",
    ]
  ) {
    assert(!isAssetId(id), id);
  }
  assert(!isAssetId(`mesh.${"a".repeat(92)}`), "97 characters");
});

Deno.test("assetTypeOf maps every prefix to its type", () => {
  for (const type of ASSET_TYPES) assertEquals(assetTypeOf(`${ASSET_ID_PREFIX[type]}.x`), type);
  assertEquals(assetTypeOf("nope"), null);
});

Deno.test("asset() returns valid IDs and throws TAE7002 with a suggestion otherwise", () => {
  assertEquals(asset("mesh.toy-car"), "mesh.toy-car");
  const error = assertThrows(() => asset("Mesh/Toy Car"), ToyArtError);
  assert(isToyArtError(error, "TAE7002"));
  assertEquals(error.details.suggestion, "mesh.toy-car");
});

Deno.test("assetIdFromFile derives the ID from the type and the file stem", () => {
  assertEquals(assetIdFromFile("source/char-windup-toy.glb"), "mesh.char-windup-toy");
  assertEquals(assetIdFromFile("felt-dots.png"), "texture.felt-dots");
  assertEquals(assetIdFromFile("levels\\shelf-one.level.json"), "level.shelf-one");
  assertEquals(assetIdFromFile("notes.txt"), null);
});

Deno.test("audio Assets (M14 §4.2): prefix audio, .ogg .mp3 .wav sources, sfx and feel are no prefixes", () => {
  assert(ASSET_TYPES.includes("audio"));
  assertEquals(ASSET_ID_PREFIX.audio, "audio");
  assertEquals(ASSET_EXTENSIONS.audio, [".ogg", ".mp3", ".wav"]);
  assert(isAssetId("audio.garden-bed"));
  assertEquals(assetTypeOf("audio.garden-bed"), "audio");
  assert(!isAssetId("sfx.boing"));
  assert(!isAssetId("feel.jump"));
  assertEquals(assetIdFromFile("source/audio/Garden Bed.ogg"), "audio.garden-bed");
  assertEquals(assetIdFromFile("squeak.mp3"), "audio.squeak");
  assertEquals(assetIdFromFile("squeak.WAV"), "audio.squeak");
});

Deno.test("midi Assets (M15 §8.1): prefix midi, .mid and .midi sources", () => {
  assert(ASSET_TYPES.includes("midi"));
  assertEquals(ASSET_ID_PREFIX.midi, "midi");
  assertEquals(ASSET_EXTENSIONS.midi, [".mid", ".midi"]);
  assert(isAssetId("midi.music-box-waltz"));
  assertEquals(assetTypeOf("midi.shop-tune"), "midi");
  assert(!isAssetId("midi.Shop_Tune"));
  assert(!isAssetId("mid.shop-tune"));
  assertEquals(assetIdFromFile("source/midi/Shop Tune.mid"), "midi.shop-tune");
  assertEquals(assetIdFromFile("waltz.MIDI"), "midi.waltz");
  assertEquals(asset("midi.waltz"), "midi.waltz");
});

Deno.test("dialogue and worldTransformation Assets (M16 §13.1, §15.1): prefixes and sources", () => {
  assert(ASSET_TYPES.includes("dialogue"));
  assert(ASSET_TYPES.includes("worldTransformation"));
  assertEquals(ASSET_ID_PREFIX.dialogue, "dialogue");
  assertEquals(ASSET_ID_PREFIX.worldTransformation, "transformation");
  assertEquals(ASSET_EXTENSIONS.dialogue, [".dialogue.json"]);
  assertEquals(ASSET_EXTENSIONS.worldTransformation, [".transformation.json"]);
  assertEquals(assetTypeOf("dialogue.gardener"), "dialogue");
  assertEquals(assetTypeOf("transformation.spring"), "worldTransformation");
  assert(!isAssetId("worldTransformation.spring"));
  assertEquals(asset("transformation.spring"), "transformation.spring");
});
