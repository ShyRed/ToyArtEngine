/**
 * Paper Cutout hull outlines (REN-14, M03 contract §9.1, principles.md §5.2): a cutout with
 * `outlinePx > 0` gets one hull child sharing its geometry, one with 0 gets none; despawns and
 * rebuilds remove the hull; style writes the outline color (front L × 0.55, hue toward ink) and
 * opacity (`outline.opacity × w(outline.enabled)`) as uniform values only.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals, assertStrictEquals } from "@std/assert";
import { styleChannel } from "@toyart/style";
import { styleFixture } from "../../materials/style_state_fixture.ts";
import { CUTOUT_OUTLINE_LIGHTNESS } from "../../cutouts/cutout_params.ts";
import { linearColorToOklab } from "../color_math.ts";
import {
  recordingMaterials,
  renderableSimulation,
  scene,
  syncFrame,
  three,
} from "../particles/renderable_test_kit.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { CutoutHulls } from "./cutout_hulls.ts";
import { CutoutMeshes } from "./cutout_meshes.ts";
import { renderPassTagOf } from "../passes/render_pass_tags.ts";

/** The linear front color every fake front material reports. */
const FRONT = { r: 0.6, g: 0.3, b: 0.2 };

function setup() {
  const sim = renderableSimulation();
  const hulls = new CutoutHulls(three, () => FRONT);
  const cutouts = new CutoutMeshes(three, recordingMaterials(), { outlines: hulls });
  cutouts.attach(sim.world, scene());
  return { sim, hulls, cutouts };
}

Deno.test("cutout hulls: outlinePx > 0 gets one hull child on the card's geometry, 0 gets none", () => {
  const { sim, hulls, cutouts } = setup();
  const outlined = sim.world.spawn({ transform: {}, paperCutout: { shape: "bush" } });
  const plain = sim.world.spawn({ transform: {}, paperCutout: { shape: "rect", outlinePx: 0 } });
  const card = cutouts.objectOf(outlined.id);
  assert(card !== undefined);
  const hull = hulls.hullOf(card);
  assert(hull !== undefined, "default outlinePx 1 draws an outline");
  assertEquals(renderPassTagOf(hull), "outline", "tagged for the pass report (M24 §4.2)");
  assertStrictEquals((hull as unknown as { parent: unknown }).parent, card);
  assertStrictEquals(hull.geometry, card.geometry as unknown);
  const plainCard = cutouts.objectOf(plain.id);
  assert(plainCard !== undefined);
  assertEquals(hulls.hullOf(plainCard), undefined);
  assertEquals(hulls.count, 1);
  cutouts.detach();
  hulls.dispose();
});

Deno.test("cutout hulls: a despawn removes the hull; a rebuild moves it to the new card", () => {
  const { sim, hulls, cutouts } = setup();
  const entity = sim.world.spawn({ transform: {}, paperCutout: { shape: "cloud", seed: 1 } });
  const first = cutouts.objectOf(entity.id);
  assert(first !== undefined);
  const firstHull = hulls.hullOf(first);
  entity.paperCutout.seed = 2;
  cutouts.sync(syncFrame(sim));
  const second = cutouts.objectOf(entity.id);
  assert(second !== undefined && second !== first);
  assertEquals(hulls.hullOf(first), undefined);
  assert(hulls.hullOf(second) !== undefined && hulls.hullOf(second) !== firstHull);
  assertEquals(hulls.count, 1);
  sim.world.despawn(entity);
  assertEquals(hulls.count, 0);
  cutouts.detach();
});

Deno.test("cutout hulls: style writes the darkened front color and the outline opacity", () => {
  const { sim, hulls, cutouts } = setup();
  const entity = sim.world.spawn({ transform: {}, paperCutout: { shape: "star", outlinePx: 2 } });
  const card = cutouts.objectOf(entity.id);
  assert(card !== undefined);
  const handle = hulls.hullMaterialOf(card);
  assert(handle !== undefined);
  for (const spec of ["diorama", "storybook"] as const) {
    const fixture = styleFixture(spec);
    const uniforms = new StyleUniforms(three);
    uniforms.upload(fixture.style, 1);
    hulls.applyStyle(uniforms);
    const vector = fixture.style.vector;
    assertAlmostEquals(handle.opacity.value, vector[styleChannel("outline.opacity")], 1e-9, spec);
    const front = new Float64Array(3);
    const outline = new Float64Array(3);
    linearColorToOklab(FRONT, front);
    linearColorToOklab(handle.color.value, outline);
    assertAlmostEquals(outline[0], front[0] * CUTOUT_OUTLINE_LIGHTNESS, 1e-6, `${spec}: L × 0.55`);
    fixture.style.set({
      ...fixture.style.preset,
      outline: { ...fixture.style.preset.outline, enabled: false },
    });
    fixture.simulation.step(1);
    uniforms.upload(fixture.style, 1);
    hulls.applyStyle(uniforms);
    assertEquals(handle.opacity.value, 0, `${spec}: outline.enabled false hides cutout outlines`);
    assert(card.visible !== false, "style never toggles visibility");
  }
  cutouts.detach();
});
