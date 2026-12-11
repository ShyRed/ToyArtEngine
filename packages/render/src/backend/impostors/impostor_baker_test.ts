/**
 * The Impostor baker (REN-39; M21 §13) without a GPU: a recording renderer and the real three.js
 * objects. Every instance of an instanced source is baked, and every bake renders through the
 * same private scene, lights and camera (new lights would key a new node build per bake).
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { IMPOSTOR_GRID } from "../../impostors/impostor_views.ts";
import type { Any } from "../grass/grass_material.ts";
import { three as threeModule } from "../particles/renderable_test_kit.ts";
import { createImpostorAtlas } from "./impostor_atlas.ts";
import { IMPOSTOR_VIEWS_PER_FRAME, ImpostorBaker } from "./impostor_baker.ts";

const three = threeModule as Any;
const LIGHT = { direction: { x: -1, y: -1, z: 0 }, color: 0xffffff, intensity: 2, ambient: 1 };

/** A renderer that records what each `render` drew. */
function recordingRenderer() {
  const renders: { scene: Any; lights: Any[]; meshes: Any[] }[] = [];
  return {
    renders,
    autoClear: true,
    getRenderTarget: () => null,
    setRenderTarget() {},
    getClearColor: (color: Any) => color,
    getClearAlpha: () => 1,
    setClearColor() {},
    clear() {},
    render(scene: Any) {
      const lights: Any[] = [], meshes: Any[] = [];
      scene.traverse((object: Any) => {
        if (object.isLight) lights.push(object);
        if (object.isMesh) meshes.push(object);
      });
      renders.push({ scene, lights, meshes });
    },
  };
}

/** An instanced unit box with instances at x = 0 and x = 10. */
function twoBoxes(): Any {
  const material = new three.MeshBasicNodeMaterial();
  const mesh = new three.InstancedMesh(new three.BoxGeometry(1, 1, 1), material, 2);
  const matrix = new three.Matrix4();
  mesh.setMatrixAt(0, matrix.makeTranslation(0, 0, 0));
  mesh.setMatrixAt(1, matrix.makeTranslation(10, 0, 0));
  return mesh;
}

Deno.test("ImpostorBaker: an instanced source bakes every instance", () => {
  const renderer = recordingRenderer();
  const baker = new ImpostorBaker(three, renderer);
  const atlas = createImpostorAtlas(three, 8);
  const bounds = baker.bake([twoBoxes()], LIGHT, atlas, 8);
  assert(bounds !== null);
  assertAlmostEquals(bounds.centre.x, 5, 1e-6);
  assert(bounds.radius > 5, `radius ${bounds.radius} covers both boxes`);
  const copy = renderer.renders[0].meshes[0];
  assertEquals(copy.count, 2, "both instances are drawn into the views");
  assertEquals(renderer.renders.length, IMPOSTOR_GRID * IMPOSTOR_GRID);
  atlas.dispose();
  baker.dispose();
});

Deno.test("ImpostorBaker: every bake renders through the same scene and lights; copies leave", () => {
  const renderer = recordingRenderer();
  const baker = new ImpostorBaker(three, renderer);
  const atlas = createImpostorAtlas(three, 8);
  baker.bake([twoBoxes()], LIGHT, atlas, 8);
  const first = renderer.renders[0];
  baker.bake([twoBoxes()], { ...LIGHT, intensity: 3 }, atlas, 8);
  const last = renderer.renders[renderer.renders.length - 1];
  assert(first.scene === last.scene, "one private scene");
  assertEquals(first.lights.length, 2);
  assert(first.lights.every((light, i) => light === last.lights[i]), "the same light objects");
  assertEquals(last.lights.find((light) => light.isDirectionalLight).intensity, 3);
  let meshes = 0;
  last.scene.traverse((object: Any) => {
    if (object.isMesh) meshes++;
  });
  assertEquals(meshes, 0, "the source copies are removed after the bake");
  atlas.dispose();
  baker.dispose();
});

Deno.test("ImpostorBaker: a sliced bake draws each view once, in slices, and leaves no copy behind (M23 §9.3)", () => {
  const renderer = recordingRenderer();
  const baker = new ImpostorBaker(three, renderer);
  const atlas = createImpostorAtlas(three, 8);
  const job = baker.begin([twoBoxes()], LIGHT, atlas, 8);
  assert(job !== null);
  assertEquals(renderer.renders.length, 0, "begin measures and clears, it draws no view");
  const views = IMPOSTOR_GRID * IMPOSTOR_GRID;
  let slices = 0;
  while (!baker.renderViews(job, IMPOSTOR_VIEWS_PER_FRAME)) {
    slices++;
    assertEquals(renderer.renders.length, slices * IMPOSTOR_VIEWS_PER_FRAME);
    assertEquals(renderer.renders.at(-1)!.meshes.length, 1, "the copy draws in its slices");
  }
  assertEquals(slices + 1, views / IMPOSTOR_VIEWS_PER_FRAME);
  assertEquals([job.viewsDone, job.done, renderer.renders.length], [views, true, views]);
  assertEquals(baker.renderViews(job, IMPOSTOR_VIEWS_PER_FRAME), true, "a done job draws nothing");
  assertEquals(renderer.renders.length, views);
  let meshes = 0;
  renderer.renders[0].scene.traverse((object: Any) => {
    if (object.isMesh) meshes++;
  });
  assertEquals(meshes, 0, "the copies are in the scene only while a slice renders");
  atlas.dispose();
  baker.dispose();
});
