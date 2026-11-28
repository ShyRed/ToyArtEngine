/**
 * Bench for the `render.style` upload during a transition (M03 contract §16.5: ≤ 0.15 ms/Frame with
 * about 400 uniforms and 100 materials): `StyleUniforms.upload` plus `ToyMaterials.applyStyle`
 * over 104 materials, with stand-in uniforms and colors. Run with `deno task bench`.
 *
 * @module
 */

import { MATERIAL_FAMILIES, type StyleState } from "@toyart/style";
import { styleFixture } from "../materials/style_state_fixture.ts";
import { ToyMaterials } from "./materials/toy_materials.ts";
import { StyleUniforms } from "./style_uniforms.ts";
import { plainUniform, standInThree } from "./three_stand_in.ts";

const { three, members } = standInThree();
const tsl = members.TSL as Record<string, unknown>;
tsl.uniform = plainUniform;
tsl.sharedUniformGroup = () => ({ needsUpdate: false });
members.Color = class {
  r = 1;
  g = 1;
  b = 1;
};
const uniforms = new StyleUniforms(three);
const materials = new ToyMaterials(three, uniforms.shared);
for (const family of MATERIAL_FAMILIES) {
  for (const colorRef of ["coral", "felt-grass", "sunflower", "cream", "#336699", "sky-blue"]) {
    for (const roleClass of ["gameplay", "environment"] as const) {
      if (materials.size >= 104) break;
      materials.acquire({
        family,
        colorRef,
        roleClass,
        parallaxLayer: -1,
        rimScale: 1,
        kind: "solid",
      });
    }
  }
}
const diorama = styleFixture("diorama").style;
const storybook = styleFixture("storybook").style;
const style = {
  version: 1,
  layoutVersion: 1,
  vector: diorama.vector.slice(),
  previousVector: diorama.vector.slice(),
  paletteVector: diorama.paletteVector,
};
const state = style as unknown as StyleState;
let tick = 0;

Deno.bench("render.style upload + 104 material writes during a transition", () => {
  tick++;
  const t = (tick % 120) / 120;
  style.previousVector.set(style.vector);
  for (let i = 0; i < style.vector.length; i++) {
    style.vector[i] = diorama.vector[i] + (storybook.vector[i] - diorama.vector[i]) * t;
  }
  style.version++;
  uniforms.upload(state, 0.5);
  materials.applyStyle(uniforms, state);
});
