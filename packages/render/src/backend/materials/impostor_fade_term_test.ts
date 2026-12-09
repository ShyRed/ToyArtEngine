/**
 * The mesh side of the Impostor fade (REN-39, §13): the shader's arithmetic Bayer level equals the
 * card's dither table, the fade comes from the drawn object's userData, and only the generated
 * kinds carry the mask (one graph per kind, so a fade never builds a pipeline). Uses the
 * recording stand-in (no GPU); the complementary coverage is checked on a GPU in
 * `impostors/impostor_gpu_test.ts`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { impostorDither } from "../../impostors/impostor_fade.ts";
import { recordingThree } from "../three_stand_in.ts";
import type { MeshStandardNodeMaterial } from "../three_types.ts";
import {
  bayer4Level,
  hasImpostorFadeMask,
  IMPOSTOR_FADE_USER_DATA,
  ImpostorFadeValue,
  objectImpostorFade,
} from "./impostor_fade_term.ts";
import { defineToyMaterialFactory } from "./material_class.ts";
import { graphKeyOf, type ToyGraphKind } from "./toy_material.ts";
import { toyThree } from "./toy_three.ts";
import { createToySharedUniforms } from "./toy_uniforms.ts";

Deno.test("the shader's arithmetic Bayer level is the card's 4 × 4 dither", () => {
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) assertEquals(bayer4Level(x, y) / 16, impostorDither(x, y));
  }
});

Deno.test("the fade of a drawn object comes from its userData (0 when unset)", () => {
  assertEquals(
    objectImpostorFade({ object: { userData: { [IMPOSTOR_FADE_USER_DATA]: 0.25 } } }),
    0.25,
  );
  const holder = new ImpostorFadeValue();
  holder.value = 0.75;
  assertEquals(
    objectImpostorFade({ object: { userData: { [IMPOSTOR_FADE_USER_DATA]: holder } } }),
    0.75,
  );
  assertEquals(objectImpostorFade({ object: { userData: {} } }), 0);
  assertEquals(objectImpostorFade({ object: null }), 0);
  assertEquals(objectImpostorFade({}), 0);
});

Deno.test("only the generated kinds carry the fade mask", () => {
  const { three } = recordingThree();
  const create = defineToyMaterialFactory(toyThree(three), createToySharedUniforms(three), {
    particle: null,
    tuft: null,
  });
  const kinds: readonly ToyGraphKind[] = ["generated", "generatedInstanced", "solid", "tuft"];
  for (const kind of kinds) {
    const material = create(graphKeyOf("clay", kind, "full")).material as MeshStandardNodeMaterial;
    assertEquals(
      material.maskNode !== null && material.maskNode !== undefined,
      hasImpostorFadeMask(kind),
      kind,
    );
  }
  assert(hasImpostorFadeMask("generatedInstanced") && !hasImpostorFadeMask("cutoutFront"));
});
