/**
 * Outline hulls never reach a shadow map (M23 §5.1, ADR 0143): the hulls of all three builders
 * (`hull_meshes.ts`, `skinned_hulls.ts`, `cutout_hulls.ts`) are drawn through the per-pass
 * counter (fake backend) in a Frame with two shadow-map renders that apply three 0.187's shadow
 * rule (`castShadow`) and, for the far cascade, the far caster filter. The scene pass counts the
 * hulls as `outline`; no `shadowMaps[i].tagged.outline` is ever above 0.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { hullRolesFor } from "../../outline/outline_params.ts";
import { meshesOf } from "../assets/mesh_loader.ts";
import { CutoutHulls } from "../cutouts/cutout_hulls.ts";
import { CutoutMeshes } from "../cutouts/cutout_meshes.ts";
import { ToyMaterials } from "../materials/toy_materials.ts";
import { loadFixtureAsset, three as modelThree } from "../models/model_test_kit.ts";
import { Hulls } from "../outline/hull_meshes.ts";
import { createSkinnedHull } from "../outline/skinned_hulls.ts";
import {
  recordingMaterials,
  renderableSimulation,
  scene as renderableScene,
  three as renderableThree,
} from "../particles/renderable_test_kit.ts";
import { installRenderPassCounter } from "../passes/render_pass_counter.ts";
import { FakeRenderer, fakeScene } from "../passes/render_pass_counter_kit.ts";
import { markRenderKind } from "../passes/render_pass_tags.ts";
import { StyleUniforms } from "../style_uniforms.ts";
import { recordingThree } from "../three_stand_in.ts";
import type { Material, Mesh, Object3D } from "../three_types.ts";
import type { CountedObject } from "../passes/render_pass_counter.ts";
import {
  FarCasterFilter,
  type FilteredCaster,
  type FilteredGeometry,
  type RenderObjectFunction,
  type RenderObjectHost,
} from "./far_caster_filter.ts";

/** A drawn object: a source caster or a hull. */
type Drawn = CountedObject & {
  castShadow?: boolean;
  matrixWorld?: { elements: ArrayLike<number> };
  geometry?: unknown;
};

const IDENTITY = { elements: Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1) };

/** The hulled targets of the three builders, with their source objects. */
async function hulledTargets(): Promise<{ sources: Drawn[]; hulls: Drawn[] }> {
  // 1. Mesh hulls (REN-09).
  const { three } = recordingThree();
  const uniforms = new StyleUniforms(three);
  const materials = new ToyMaterials(three, uniforms.shared);
  const hulls = new Hulls(three, hullRolesFor("all"));
  const children: unknown[] = [];
  const source = {
    children,
    castShadow: true,
    matrixWorld: IDENTITY,
    userData: {},
    isMesh: true,
    material: {},
    geometry: { name: "geometry" },
    add(child: unknown) {
      children.push(child);
      return this;
    },
  } as unknown as Mesh;
  const target = {
    id: 1,
    object: source,
    role: "player" as const,
    outline: "auto" as const,
    materialEntry: materials.acquireEntry({
      family: "vinyl",
      colorRef: "coral",
      roleClass: "gameplay",
      parallaxLayer: -1,
      rimScale: 1,
      kind: "solid",
    }),
  };
  hulls.update(target);
  const meshHull = hulls.hullOf(target);
  assert(meshHull !== undefined);

  // 2. Skinned hulls (REN-28).
  const asset = await loadFixtureAsset();
  const skinned = meshesOf(asset.instantiate())[0];
  skinned.castShadow = true;
  const material = new modelThree.MeshStandardNodeMaterial() as unknown as Material;
  const skinnedHull = createSkinnedHull(modelThree, skinned as never, material);

  // 3. Paper Cutout hulls (M21).
  const sim = renderableSimulation();
  const cutoutHulls = new CutoutHulls(renderableThree, () => ({ r: 0.5, g: 0.5, b: 0.5 }));
  const cutouts = new CutoutMeshes(renderableThree, recordingMaterials(), {
    outlines: cutoutHulls,
  });
  cutouts.attach(sim.world, renderableScene());
  const card = sim.world.spawn({ transform: {}, paperCutout: { shape: "bush" } });
  const cardObject = cutouts.objectOf(card.id) as unknown as Object3D & { castShadow: boolean };
  cardObject.castShadow = true;
  const cutoutHull = cutoutHulls.hullOf(cardObject as never);
  assert(cutoutHull !== undefined);

  return {
    sources: [source, skinned, cardObject] as unknown as Drawn[],
    hulls: [meshHull, skinnedHull, cutoutHull] as unknown as Drawn[],
  };
}

/**
 * The fake renderer with three's render-object slot: each draw goes through the current
 * function, as `Renderer._renderObjectDirect` does.
 */
class SlotRenderer extends FakeRenderer implements RenderObjectHost {
  #slot: RenderObjectFunction | null = null;
  getRenderObjectFunction() {
    return this.#slot;
  }
  setRenderObjectFunction(fn: RenderObjectFunction | null) {
    this.#slot = fn;
  }
  /** Draws `object` through the slot (or directly without one). */
  submit(object: Drawn): void {
    const slot = this.#slot;
    if (slot === null) {
      this.drawObject(object, 300);
      return;
    }
    const caster = object as unknown as FilteredCaster;
    const geometry = { boundingSphere: { radius: 1 } } as FilteredGeometry;
    slot(caster, null, null, geometry, null, null, null, null, 0);
  }
}

Deno.test("no outline hull is drawn into any shadow map (hulled, skinned and cutout targets)", async () => {
  const { sources, hulls } = await hulledTargets();
  for (const hull of hulls) assertEquals(hull.castShadow, false, "every builder: castShadow off");
  const drawnObjects = [...sources, ...hulls];
  const renderer = new SlotRenderer();
  const counter = installRenderPassCounter(renderer);
  const far = new FarCasterFilter();
  far.minRadiusM = 0.1; // every caster here is larger: the filter forwards, the shadow rule decides
  /** three 0.187's shadow render-object function: only `castShadow` objects are drawn. */
  const shadowRule: RenderObjectFunction = (object) => {
    const drawn = object as unknown as Drawn;
    if (drawn.castShadow === true) renderer.drawObject(drawn, 300);
  };
  const cascades = [0, 1].map((index) => ({
    renderShadow(frame: { renderer: RenderObjectHost }) {
      const name = main.name;
      main.name = `Shadow Map [ ID: ${index} ]`; // as ShadowNode.renderShadow names it
      (frame.renderer as unknown as FakeRenderer).render(main, null);
      main.name = name;
    },
  }));
  far.install(cascades[1]);
  const main = fakeScene("toyart:scene", (fake) => {
    const slotted = fake as SlotRenderer;
    if (main.name.startsWith("Shadow Map")) {
      for (const object of drawnObjects) slotted.submit(object);
      return;
    }
    for (const cascade of cascades) {
      renderer.setRenderObjectFunction(shadowRule); // ShadowNode.updateShadow
      cascade.renderShadow({ renderer });
      renderer.setRenderObjectFunction(null);
    }
    for (const object of drawnObjects) slotted.submit(object);
  });
  markRenderKind(main as unknown as Object3D, "scene");
  renderer.info.reset();
  renderer.render(main, null);
  counter.publish();
  const report = counter.report;
  assertEquals(report.passes.outline.drawCalls, 3, "the scene pass draws every hull");
  assertEquals(report.shadowMaps.length, 2);
  for (const shadow of report.shadowMaps) {
    assertEquals(shadow.drawCalls, 3, "the three sources cast");
    assertEquals(shadow.tagged.outline ?? 0, 0, "no outline hull in a shadow map");
  }
  assertEquals(far.kept + far.skipped, drawnObjects.length, "filtered in the far cascade only");
});
