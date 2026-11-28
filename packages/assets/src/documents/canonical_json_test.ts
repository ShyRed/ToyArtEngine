/**
 * Canonical JSON (M04 §3.3, D4): context-free key order (envelope head keys, entity entry keys
 * `id`/`$prefab`/`$add`, `$overrides` last, UTF-16 code units elsewhere, a non-BMP key ordered
 * against a BMP key), the exact `JSON.stringify(v, null, 2)` layout, idempotence, `-0` and
 * TAE7208 for values normalization rejects.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { compareDocumentKeys, formatDocument } from "./canonical_json.ts";
import type { DocumentEnvelope } from "./envelope.ts";

Deno.test("compareDocumentKeys: head keys, then UTF-16 code units, $overrides last", () => {
  const keys = [
    "zeta",
    "$overrides",
    "id",
    "formatVersion",
    "$add",
    "type",
    "$prefab",
    "Alpha",
    "alpha",
    "$schema",
    "ｚ",
    "\u{1F600}",
    "",
  ];
  assertEquals(keys.sort(compareDocumentKeys), [
    "$schema",
    "type",
    "formatVersion",
    "id",
    "$prefab",
    "$add",
    "",
    "Alpha",
    "alpha",
    "zeta",
    "\u{1F600}", // D83D DE00 sorts before FF5A by UTF-16 code units (not by code point)
    "ｚ",
    "$overrides",
  ]);
});

Deno.test("formatDocument: exact JSON.stringify(v, null, 2) layout with ordered keys at every level", () => {
  const document = {
    entities: [{
      $overrides: { lid: { mesh: {} } },
      transform: { position: { z: 3, x: 1, y: 2 } },
      $prefab: "prefab.crate",
      id: "crate-1",
    }],
    formatVersion: 2,
    type: "level",
    $schema: "../schemas/level.schema.json",
    id: "level.shelf-one",
    componentVersions: { transform: 1, mesh: 1 },
    empty: {},
    none: [],
  };
  const expected = `{
  "$schema": "../schemas/level.schema.json",
  "type": "level",
  "formatVersion": 2,
  "id": "level.shelf-one",
  "componentVersions": {
    "mesh": 1,
    "transform": 1
  },
  "empty": {},
  "entities": [
    {
      "id": "crate-1",
      "$prefab": "prefab.crate",
      "transform": {
        "position": {
          "x": 1,
          "y": 2,
          "z": 3
        }
      },
      "$overrides": {
        "lid": {
          "mesh": {}
        }
      }
    }
  ],
  "none": []
}
`;
  assertEquals(formatDocument(document as DocumentEnvelope), expected);
});

Deno.test("formatDocument is idempotent and drops undefined keys; -0 is written as 0", () => {
  const document = {
    type: "testDoc",
    formatVersion: 1,
    value: -0,
    list: [-0, 0.1, 123456.789, 1e-7],
    skipped: undefined,
    text: 'a\u{1F600}"\\\n',
  } as unknown as DocumentEnvelope;
  const once = formatDocument(document);
  assertEquals(formatDocument(JSON.parse(once)), once);
  assert(!once.includes("-0") && !once.includes("skipped"));
  assert(once.includes('"value": 0'));
  assert(once.includes("1e-7"), "numbers as JSON.stringify writes them");
  assert(once.endsWith("}\n") && !once.includes("\r"));
});

Deno.test("formatDocument throws TAE7208 for values normalization rejects", () => {
  for (
    const bad of [{ x: Number.NaN }, { s: "\uD800" }, JSON.parse('{"__proto__": 1}'), {
      n: 2 ** 60,
    }]
  ) {
    const error = assertThrows(
      () => formatDocument({ type: "testDoc", formatVersion: 1, ...bad } as DocumentEnvelope),
      ToyArtError,
    );
    assert(isToyArtError(error, "TAE7208"), error.message);
  }
});
