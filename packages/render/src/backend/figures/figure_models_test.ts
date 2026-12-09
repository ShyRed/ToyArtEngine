/**
 * Toy Figures in model slots (M21 §15.2, §15.4), headless with the real `three/webgpu` module:
 * the slot waits while the figure is generated, then draws one skinned primitive per (part, slot)
 * with toy materials and skinned hulls on one skeleton, plus the Face Decal skinned to `head`; a
 * new figure version rebuilds the instance; the decal's cell follows `toyFigureFace`.
 *
 * @module
 */

import { assert, assertEquals, assertExists } from "@std/assert";
import {
  type ComponentData,
  defineComponent,
  definePlugin,
  defineResource,
  type EntityId,
  field,
} from "@toyart/core";
import {
  buildToyFigure,
  faceAtlasCacheKey,
  faceAtlasCellPx,
  paintFaceAtlas,
  randomToyFigureSpec,
} from "@toyart/procgen/generators";
import type { ToyFigureModel } from "../../figures/toy_figure_models.ts";
import { modelSyncSetup, three } from "../models/model_sync_kit.ts";
import { isSkinnedMesh, type SkinnedMesh } from "../three_types_skinning.ts";
import { FACE_CELL_KEY, objectFaceCell } from "./face_material.ts";
import { buildFigureAsset } from "./figure_mesh.ts";

/** A figure model for `seed` (detail 1, a head-nod clip). */
function figureModel(seed: number, version = 1): ToyFigureModel {
  const spec = { ...randomToyFigureSpec(seed, seed % 2 === 0 ? "humanoid" : "critter"), detail: 1 };
  const figure = buildToyFigure(spec, seed);
  const cellPx = faceAtlasCellPx(spec.detail);
  return {
    figure,
    clips: [{
      name: "idle",
      durationS: 1,
      tracks: [{
        bone: "head",
        property: "quaternion",
        times: Float32Array.of(0, 1),
        values: Float32Array.of(0, 0, 0, 1, 0, 0.2, 0, 0.98),
      }],
    }],
    faceAtlas: {
      key: faceAtlasCacheKey(spec.face, cellPx),
      width: cellPx * 4,
      height: cellPx * 2,
      pixels: paintFaceAtlas(spec.face, cellPx),
    },
    faceColor: "#2B2622",
    version,
  };
}

/** Test copy of animation's `toyFigureFace` (render reads `expression` by name). */
const FaceStandIn = defineComponent("toyFigureFace", {
  doc: "Test-only copy of the toyFigureFace expression.",
  visual: true,
  fields: {
    expression: field.enum(["neutral", "blink", "happy", "hurt", "surprised", "talkA", "talkB"]),
  },
});

/** The stand-in's data (animation declares the real Component type; render does not import it). */
type FaceData = ComponentData<typeof FaceStandIn>;

/** The engine's Resource as a test stand-in: models by Entity. */
function figuresPlugin(models: Map<EntityId, ToyFigureModel>) {
  return definePlugin({
    name: "toyFigureModelsStandIn",
    components: [FaceStandIn],
    resources: [
      defineResource("toyFigureModels", {
        doc: "Test-only Toy Figure models by Entity.",
        create: () => ({ model: (id: EntityId) => models.get(id) }),
      }),
    ],
  });
}

Deno.test("buildFigureAsset: one skinned primitive per part slot on one Toy Rig skeleton", () => {
  const model = figureModel(4);
  const asset = buildFigureAsset(three, model);
  assert(asset.skinned);
  assertEquals(asset.boneNames.length, 14);
  assertEquals(asset.boneNames[5], "head");
  const slots = model.figure.mesh.parts.reduce((sum, part) => sum + part.slots.length, 0);
  assert(
    asset.materials.length >= model.figure.mesh.parts.length && asset.materials.length <= slots,
  );
  assertEquals(asset.clips.get("idle")!.tracks[0].name, "head.quaternion");
  const instance = asset.instantiate();
  const meshes: SkinnedMesh[] = [];
  instance.traverse((object) => {
    if (isSkinnedMesh(object)) meshes.push(object);
  });
  assertEquals(meshes.length, asset.materials.length);
  for (const mesh of meshes) {
    assert(mesh.geometry.hasAttribute("outlineNormal"));
    assert(mesh.geometry.hasAttribute("toyBindPosition"));
    assert(mesh.geometry.hasAttribute("toyDetail"));
    assertEquals(mesh.skeleton, meshes[0].skeleton);
  }
  let triangles = 0;
  for (const mesh of meshes) triangles += mesh.geometry.index!.count / 3;
  assertEquals(triangles, model.figure.triangles);
  const second = asset.instantiate();
  assert(second !== instance, "fresh bones per instance");
  asset.dispose();
});

Deno.test("a Toy Figure slot loads, draws with its Face Decal, rebuilds and follows the face", async () => {
  const models = new Map<EntityId, ToyFigureModel>();
  const { simulation, sync, run } = await modelSyncSetup(undefined, {}, [figuresPlugin(models)]);
  const figure = simulation.world.spawn({
    transform: {},
    model: { asset: "mesh.toy-figure" },
    readability: { role: "character" },
  });
  const faceName = FaceStandIn.name as never;
  simulation.world.add(figure, faceName, { expression: "neutral" } as never);
  run();
  const slot = sync.models.slotOf(figure.id)!;
  assertEquals(slot.state, "loading");

  models.set(figure.id, figureModel(4));
  run();
  assertEquals(slot.state, "ready");
  const instance = slot.instance!;
  assertExists(instance);
  assert(instance.skinned);
  assert(instance.primitives.length >= 3);
  for (const primitive of instance.primitives) {
    const hull = sync.hulls.hullOf(primitive.hull) as unknown as SkinnedMesh | undefined;
    assert(hull?.isSkinnedMesh === true, "every primitive has a skinned outline hull");
  }
  const faces: SkinnedMesh[] = [];
  instance.root.traverse((object) => {
    if (object.name === "toy-figure-face" && isSkinnedMesh(object)) faces.push(object);
  });
  assertEquals(faces.length, 1, "one Face Decal");
  const face = faces[0];
  assertEquals(face.skeleton, (instance.primitives[0].mesh as SkinnedMesh).skeleton);
  assertEquals(sync.models.figures.atlasCount, 1);

  const before = (face.material as unknown as { name: string }).name;
  assertEquals(before, "toy-figure-face");
  const faceData = (simulation.world.get(figure.id) as unknown as { toyFigureFace: FaceData })
    .toyFigureFace;
  faceData.expression = "happy";
  (face as unknown as { onBeforeRender: () => void }).onBeforeRender();
  assertEquals(face.userData[FACE_CELL_KEY], 2, "happy is atlas cell 2");
  assertEquals(objectFaceCell({ object: face }), 2, "the material's per-object cell reads it");

  models.set(figure.id, figureModel(4, 2));
  run();
  assert(slot.instance !== instance, "a new figure version rebuilds the instance");
  assertEquals((face as unknown as { parent: unknown }).parent, null, "the old Face Decal is gone");
  assertEquals(sync.models.figures.atlasCount, 1);

  simulation.world.despawn(figure);
  run();
  assertEquals(sync.models.figures.atlasCount, 0, "the atlas is freed with its last figure");
});

Deno.test("figures with the same face share one face material; each keeps its own expression", async () => {
  const models = new Map<EntityId, ToyFigureModel>();
  const { simulation, sync, run } = await modelSyncSetup(undefined, {}, [figuresPlugin(models)]);
  const faceName = FaceStandIn.name as never;
  const spawn = (expression: string) => {
    const figure = simulation.world.spawn({
      transform: {},
      model: { asset: "mesh.toy-figure" },
      readability: { role: "character" },
    });
    simulation.world.add(figure, faceName, { expression } as never);
    models.set(figure.id, figureModel(4));
    return figure;
  };
  const first = spawn("neutral");
  const second = spawn("happy");
  run();
  const faceOf = (id: EntityId) => {
    let found: SkinnedMesh | undefined;
    sync.models.slotOf(id)!.instance!.root.traverse((object) => {
      if (object.name === "toy-figure-face" && isSkinnedMesh(object)) found = object;
    });
    return found!;
  };
  const a = faceOf(first.id), b = faceOf(second.id);
  assert(a.material === b.material, "one material for the same atlas and ink");
  assertEquals(sync.models.figures.faceMaterialCount, 1);
  assertEquals([a.userData[FACE_CELL_KEY], b.userData[FACE_CELL_KEY]], [0, 2]);

  simulation.world.despawn(first);
  run();
  assertEquals(sync.models.figures.faceMaterialCount, 1, "the other figure still draws it");
  simulation.world.despawn(second);
  run();
  assertEquals(sync.models.figures.faceMaterialCount, 0);
  assertEquals(sync.models.figures.atlasCount, 0);
});
