/**
 * The `ownerState` term (PERF-15; M23 §4.4): the `generatedInstanced` graph reads the instance
 * attribute in its vertex stage (the hidden collapse) and its fade mask, the `generated` graph
 * keeps the per-object uniform, and the outline hull material built for a `generatedInstanced`
 * geometry reads the hidden flag too. Built with the real three.js nodes (no GPU) and a spy on
 * `TSL.attribute`; the pixels are checked on a GPU in `impostors/impostor_gpu_test.ts`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGeneratedVertexStage } from "../generated/generated_vertex.ts";
import type { Any } from "../grass/grass_material.ts";
import { defineHullMaterialFactory } from "../outline/hull_material.ts";
import { three } from "../particles/renderable_test_kit.ts";
import type { ThreeModule } from "../three_types.ts";
import { defineToyMaterialFactory } from "./material_class.ts";
import { OWNER_HIDDEN_MIN, OWNER_STATE_ATTRIBUTE, ownerStateHidden } from "./owner_state_term.ts";
import { graphKeyOf } from "./toy_material.ts";
import { toyThree } from "./toy_three.ts";
import { createToySharedUniforms } from "./toy_uniforms.ts";

/** The real three.js module with `TSL.attribute` recording the names asked for. */
function spiedThree(): { readonly module: ThreeModule; readonly names: string[] } {
  const real = three as Any;
  const names: string[] = [];
  const TSL = {
    ...real.TSL,
    attribute: (name: string, type?: string) => {
      names.push(name);
      return real.TSL.attribute(name, type);
    },
  };
  return { module: { ...real, TSL } as ThreeModule, names };
}

Deno.test("ownerStateHidden: hidden from 0.5", () => {
  assertEquals(OWNER_HIDDEN_MIN, 0.5);
  assertEquals([0, 0.49, 0.5, 1].map(ownerStateHidden), [false, false, true, true]);
});

Deno.test("generatedInstanced reads ownerState in its vertex stage and fade mask; generated does not", () => {
  const { module, names } = spiedThree();
  const create = defineToyMaterialFactory(toyThree(module), createToySharedUniforms(module), {
    particle: null,
    tuft: null,
    generated: createGeneratedVertexStage(module).stage,
  });
  create(graphKeyOf("clay", "generated", "full"));
  assert(!names.includes(OWNER_STATE_ATTRIBUTE), "the generated kind keeps the per-object uniform");
  names.length = 0;
  const instanced = create(graphKeyOf("clay", "generatedInstanced", "full")).material as Any;
  assertEquals(
    names.filter((name) => name === OWNER_STATE_ATTRIBUTE).length,
    3,
    "the sway phase, the hidden collapse and the fade mask",
  );
  assert(instanced.positionNode !== null && instanced.maskNode !== null);
});

Deno.test("a hull material for a generatedInstanced geometry reads the hidden flag (M23 §4.4)", () => {
  const { module, names } = spiedThree();
  const factory = defineHullMaterialFactory(module, (module as Any).TSL.uniform(2));
  factory(false);
  assert(!names.includes(OWNER_STATE_ATTRIBUTE), "an ordinary hull does not");
  const owned = factory(false, true);
  assert(names.includes(OWNER_STATE_ATTRIBUTE), "the owner-state variant does");
  assert((owned.material as Any).vertexNode !== null);
});
