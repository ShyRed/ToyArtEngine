/**
 * Prototype safety of core data operations (M04 D16, core half): `createData`, `mergeData`
 * (records, objects, unknown keys) and the document codec look keys up with `Object.hasOwn` and
 * write own properties, so keys such as "__proto__", "constructor" and "prototype" taken from
 * `JSON.parse` output can neither pollute `Object.prototype` nor change an object's prototype.
 * Core names reject the three words (TAE1004).
 *
 * The same probe also runs in a child `deno eval --unstable-unsafe-proto`, which restores the
 * browser's `Object.prototype.__proto__` accessor (plain Deno removes it, which would hide a bug).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { decodeComponentData, encodeComponentData } from "./document_codec.ts";
import { createData, mergeData } from "./field_values.ts";
import { assertValidName } from "./names.ts";
import { field } from "./schema.ts";

/** Runs every core operation on hostile input; returns what the probe observed. */
export function runProtoProbe(): Record<string, unknown> {
  const fields = {
    settings: field.object({ speed: field.number({ default: 1 }) }),
    materials: field.record(field.object({ roughness: field.number({ default: 0.5 }) })),
    tags: field.record(field.string()),
    shape: field.variant("type", {
      box: { size: field.number({ default: 1 }) },
      ball: { radius: field.number({ default: 1 }) },
    }, { default: "box" }),
  };
  const hostile = JSON.parse(`{
    "__proto__": { "polluted": 1 },
    "constructor": { "prototype": { "polluted": 2 } },
    "settings": { "__proto__": { "polluted": 3 } },
    "materials": { "__proto__": { "roughness": 0.9, "polluted": 4 }, "prototype": { "roughness": 0.1 } },
    "tags": { "__proto__": "x", "constructor": "y" },
    "shape": { "type": "__proto__" }
  }`);
  const created = createData(fields, hostile);
  const target = createData(fields);
  mergeData(fields, target, hostile);
  mergeData(fields, target, hostile, { nullClearsOptional: true });
  const encoded = encodeComponentData(
    { name: "probe", fields, version: 1 } as never,
    target,
    { purpose: "save", refOf: () => null },
    [],
  );
  const decoded = decodeComponentData(
    { name: "probe", fields, version: 1 } as never,
    hostile,
    { purpose: "authored", onRef: () => {} },
    [],
  );
  const results = [created, target, encoded, decoded];
  return {
    pollutedGlobal: (({}) as Record<string, unknown>).polluted ?? null,
    prototypesIntact: results.every((value) =>
      Object.getPrototypeOf(value) === Object.prototype &&
      Object.getPrototypeOf((value as Record<string, unknown>).materials) === Object.prototype &&
      Object.getPrototypeOf((value as Record<string, unknown>).settings ?? {}) === Object.prototype
    ),
    ownProtoKey: Object.hasOwn(target.materials as object, "__proto__"),
  };
}

Deno.test("hostile keys never reach Object.prototype or an object's prototype (plain Deno)", () => {
  const observed = runProtoProbe();
  assertEquals(observed, { pollutedGlobal: null, prototypesIntact: true, ownProtoKey: true });
});

Deno.test("the same probe under --unstable-unsafe-proto (browser __proto__ semantics)", async () => {
  const probeUrl = new URL(import.meta.url).href;
  const code = `
    import { runProtoProbe } from ${JSON.stringify(probeUrl)};
    const hasAccessor = Object.getOwnPropertyDescriptor(Object.prototype, "__proto__") !== undefined;
    console.log(JSON.stringify({ hasAccessor, ...runProtoProbe() }));
  `;
  const { code: exitCode, stdout, stderr } = await new Deno.Command(Deno.execPath(), {
    args: ["eval", "--unstable-unsafe-proto", "--ext=ts", code],
    stdout: "piped",
    stderr: "piped",
  }).output();
  const text = new TextDecoder().decode(stdout).trim().split("\n").at(-1) ?? "";
  assertEquals(exitCode, 0, new TextDecoder().decode(stderr));
  assertEquals(JSON.parse(text), {
    hasAccessor: true,
    pollutedGlobal: null,
    prototypesIntact: true,
    ownProtoKey: true,
  });
});

Deno.test("core names reject __proto__, constructor and prototype (TAE1004)", () => {
  for (const name of ["__proto__", "constructor", "prototype"]) {
    for (const kind of ["Component", "Resource", "event"] as const) {
      try {
        assertValidName(kind, name);
        assert(false, `${kind} ${name} was accepted`);
      } catch (error) {
        assert(isToyArtError(error, "TAE1004"), String(error));
      }
    }
  }
});
