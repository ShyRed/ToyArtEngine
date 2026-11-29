/**
 * Asset sidecars (AST-01, M04 §10.2a): the sidecar file name, a valid sidecar, and the checks of
 * its Asset ID, aliases and import settings.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError, type ToyArtError } from "@toyart/core";
import { loadDocument } from "../documents/load_document.ts";
import { assetSidecarFormat, sidecarFileOf } from "./sidecar_format.ts";

/** Load a sidecar body (envelope added). */
function load(body: Record<string, unknown>) {
  return loadDocument(
    assetSidecarFormat,
    { type: "assetSidecar", formatVersion: 1, ...body },
    { registry: null, file: "source/x.glb.asset.json" },
  );
}

/** Problem paths of an invalid sidecar (TAE7201). */
function problems(body: Record<string, unknown>): string[] {
  const error = assertThrows(() => load(body)) as ToyArtError;
  assert(isToyArtError(error, "TAE7201"), error.message);
  return error.problems.map((problem) => problem.path);
}

Deno.test("sidecarFileOf appends .asset.json with '/' separators", () => {
  assertEquals(
    sidecarFileOf("source/char-windup-toy.glb"),
    "source/char-windup-toy.glb.asset.json",
  );
  assertEquals(sidecarFileOf("source\\felt-dots.png"), "source/felt-dots.png.asset.json");
});

Deno.test("a sidecar with an ID, aliases and import settings of its type loads", () => {
  const sidecar = load({
    $schema: "../../../../schemas/asset-sidecar.schema.json",
    asset: "mesh.prop-draco-crate",
    aliases: ["mesh.old-crate"],
    import: { compression: "keep" },
  });
  assertEquals(sidecar.asset, "mesh.prop-draco-crate");
  assertEquals(load({ asset: "texture.felt-dots", import: { usage: "normal" } }).import, {
    usage: "normal",
  });
});

Deno.test("sidecar checks: binary types only, aliases of the same type and not itself, import keys of the type", () => {
  assert(problems({ asset: "level.demo" }).includes("asset"));
  const paths = problems({
    asset: "mesh.crate",
    aliases: ["mesh.crate", "texture.crate"],
    import: { usage: "color" },
  });
  for (const expected of ["aliases[0]", "aliases[1]", "import.usage"]) {
    assert(paths.includes(expected), `${expected} missing from ${paths.join(", ")}`);
  }
});
