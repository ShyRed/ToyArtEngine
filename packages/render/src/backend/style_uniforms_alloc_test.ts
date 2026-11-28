/**
 * PERF-05 allocation gate for the style uniform upload (M03 contract §16.6, U11): `upload` during a
 * transition (a new vector every Tick, several Frame alphas per Tick), the per-material writes of
 * `ToyMaterials.applyStyle` and the hull style writes allocate nothing. Stand-in uniforms and colors
 * (no GPU). Runs only under `deno task test:alloc` (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { MATERIAL_FAMILIES, type StyleState } from "@toyart/style";
import { styleFixture } from "../materials/style_state_fixture.ts";
import { Hulls } from "./outline/hull_meshes.ts";
import { ToyMaterials } from "./materials/toy_materials.ts";
import { StyleUniforms } from "./style_uniforms.ts";
import { plainUniform, standIn, standInThree } from "./three_stand_in.ts";
import type { Mesh } from "./three_types.ts";

/**
 * Frame alphas as pre-boxed numbers (a mixed array keeps tagged elements): production passes
 * `time.alpha`, a number already on the heap; a double computed in the harness would be boxed at
 * the call and counted against the code under test.
 */
const FRAME_ALPHAS: readonly unknown[] = [0.25, 0.75, "tagged"];

Deno.test({
  name: "style upload, material style writes and hull style writes do not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const { three, members } = standInThree();
    const tsl = members.TSL as Record<string, unknown>;
    // Plain uniforms: the gate measures the upload code, not Proxy stand-ins.
    tsl.uniform = plainUniform;
    tsl.sharedUniformGroup = () => ({ needsUpdate: false });
    members.Color = class {
      r = 1;
      g = 1;
      b = 1;
    };
    const uniforms = new StyleUniforms(three);
    const materials = new ToyMaterials(three, uniforms.shared);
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
    for (const family of MATERIAL_FAMILIES) {
      for (const colorRef of ["coral", "felt-grass", "#336699"]) {
        materials.acquire({
          family,
          colorRef,
          roleClass: "gameplay",
          parallaxLayer: -1,
          rimScale: 1,
          kind: "solid",
        });
      }
    }
    const hulls = new Hulls(three, ["player", "collectible"]);
    for (const role of ["player", "collectible"] as const) {
      const entry = materials.acquireEntry({
        family: "vinyl",
        colorRef: role === "player" ? "coral" : "sunflower",
        roleClass: "gameplay",
        parallaxLayer: -1,
        rimScale: 1,
        kind: "solid",
      });
      const object = standIn() as unknown as Mesh;
      hulls.update({
        id: role === "player" ? 1 : 2,
        object,
        role,
        outline: "auto",
        materialEntry: entry,
      });
    }
    let tick = 0;
    await assertNoAllocation({
      label: "upload + applyStyle over 41 materials and 2 hulls during a transition",
      warmUp: 20_000,
      iteration: () => {
        tick++;
        const t = (tick % 120) / 120;
        style.previousVector.set(style.vector);
        for (let i = 0; i < style.vector.length; i++) {
          style.vector[i] = diorama.vector[i] + (storybook.vector[i] - diorama.vector[i]) * t;
        }
        style.version++;
        for (let frame = 0; frame < 2; frame++) {
          uniforms.upload(state, FRAME_ALPHAS[frame] as number);
          uniforms.setTickTime(tick / 60 + frame / 120);
          materials.applyStyle(uniforms, state);
          hulls.applyStyle(uniforms);
        }
      },
    });
  },
});
