/**
 * Unsupported 3D formats (AST-14, M04 §10.2): TAE7010 names the file and the glTF conversion
 * steps, at import and at `assets.registerEntry`.
 *
 * @module
 */

import { assert, assertThrows } from "@std/assert";
import { isToyArtError, ToyArtError } from "@toyart/core";
import { createAssetRegistry } from "./registry/asset_registry.ts";
import { checkSupportedFile, UNSUPPORTED_FORMATS } from "./unsupported_formats.ts";

Deno.test("checkSupportedFile throws TAE7010 for every listed format and passes glTF", () => {
  for (const extension of Object.keys(UNSUPPORTED_FORMATS)) {
    const error = assertThrows(
      () => checkSupportedFile(`hero${extension.toUpperCase()}`),
      ToyArtError,
    );
    assert(isToyArtError(error, "TAE7010"), extension);
    assert(error.fix.includes("glTF"), error.fix);
  }
  checkSupportedFile("hero.glb");
  checkSupportedFile("felt-dots.png");
});

Deno.test("registerEntry rejects an unsupported file with TAE7010", () => {
  const registry = createAssetRegistry();
  const error = assertThrows(
    () =>
      registry.registerEntry("mesh.hero", {
        type: "mesh",
        file: "source/hero.fbx",
        hash: "sha256-0",
        size: 0,
        deps: [],
      }),
    ToyArtError,
  );
  assert(isToyArtError(error, "TAE7010"));
  assert(!registry.has("mesh.hero"));
});
