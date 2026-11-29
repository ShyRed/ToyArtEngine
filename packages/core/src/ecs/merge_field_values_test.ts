/**
 * `mergeData` in patch contexts (M04 §4.2, D16): `{ nullClearsOptional: true }` unsets an optional
 * field (nested objects and optional record values included), plain merges keep null as data for
 * validation to report, and every lookup of a key taken from the patch is an own-property lookup.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createData, mergeData, validateData } from "./field_values.ts";
import { field } from "./schema.ts";

const model = {
  asset: field.assetId("mesh"),
  texture: field.optional(field.assetId("texture")),
  look: field.object({ tint: field.optional(field.color()), gloss: field.number({ default: 0 }) }),
  layers: field.record(field.optional(field.number())),
};

Deno.test("nullClearsOptional: null unsets optional fields at any depth", () => {
  const data = createData(model, {
    asset: "mesh.toy",
    texture: "texture.felt",
    look: { tint: "#ff0000", gloss: 1 },
    layers: { a: 1, b: 2 },
  });
  const patch = JSON.parse('{"texture": null, "look": {"tint": null}, "layers": {"a": null}}');
  mergeData(model, data, patch, { nullClearsOptional: true });
  assertEquals(data, { asset: "mesh.toy", look: { gloss: 1 }, layers: { b: 2 } });
  assertEquals(Object.hasOwn(data, "texture"), false, "the key is gone, not undefined");
  assertEquals(validateData(model, data), []);
});

Deno.test("without the option a null stays data, so validation reports it", () => {
  const data = createData(model, { asset: "mesh.toy", texture: "texture.felt" });
  mergeData(model, data, JSON.parse('{"texture": null}'));
  assertEquals(validateData(model, data).map((problem) => problem.path), ["texture"]);
});

Deno.test("null on a required field is never a clear, even with the option", () => {
  const data = createData(model, { asset: "mesh.toy" });
  mergeData(model, data, JSON.parse('{"asset": null}'), { nullClearsOptional: true });
  assertEquals(validateData(model, data).map((problem) => problem.path), ["asset"]);
});

Deno.test("record merges look up existing keys with Object.hasOwn", () => {
  const scores = { byName: field.record(field.object({ value: field.number({ default: 0 }) })) };
  const data = createData(scores, { byName: { a: { value: 1 } } });
  // "toString" and "constructor" exist on the prototype chain; they are new keys here.
  mergeData(scores, data, JSON.parse('{"byName": {"toString": {"value": 2}, "a": {"value": 3}}}'));
  mergeData(scores, data, JSON.parse('{"byName": {"constructor": {"value": 4}}}'));
  assertEquals(data, {
    byName: { a: { value: 3 }, toString: { value: 2 }, constructor: { value: 4 } },
  });
});
