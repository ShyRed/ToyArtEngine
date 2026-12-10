/**
 * The decal renderer (M16 contract §16) on the real three.js module (CPU objects, no GPU): a mesh
 * conforming to the static ground only (not to a dynamic body), placed at World − origin, opacity
 * following the fade, a despawn at the end of the lifetime that frees the mesh; TAE2017 once per
 * failed texture; the toon decal material's draw state; the lazy hook loads on the first decal.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { captureLogs, createSimulation, type Simulation } from "@toyart/core";
import type { AssetHandle, AssetRegistry } from "@toyart/assets";
import { createRenderPlugin } from "../render_plugin.ts";
import { DecalHook } from "../backend/decal_hook.ts";
import { KEEPS_FLOOR_BELOW } from "../backend/materials/toy_lighting_model.ts";
import { createToyMaterialUniforms } from "../backend/materials/toy_material_uniforms.ts";
import { toyThree } from "../backend/materials/toy_three.ts";
import { StyleUniforms } from "../backend/style_uniforms.ts";
import type { Material, Mesh, Scene, Texture, ThreeModule } from "../backend/three_types.ts";
import { DECAL_POLYGON_OFFSET, defineDecalMaterialFactory } from "./decal_material.ts";
import { buildDecalGeometry } from "./decal_geometry.ts";
import { DecalRenderer, type DecalToyMaterials } from "./decal_renderer.ts";
import { renderPassTagOf } from "../backend/passes/render_pass_tags.ts";

const three = (await import("three/webgpu")) as unknown as ThreeModule;

/** A registry stand-in: `texture.ok` is ready, anything else failed; it records every ID acquired. */
function fakeAssets(): Pick<AssetRegistry, "acquire"> & { released: number; acquired: string[] } {
  const assets = {
    released: 0,
    acquired: [] as string[],
    acquire(id: string): AssetHandle<unknown> {
      assets.acquired.push(id);
      const ok = id === "texture.ok";
      return {
        id,
        type: "texture",
        status: ok ? "ready" : "failed",
        value: ok ? { isTexture: true } : undefined,
        error: ok ? undefined : new Error("no such file") as never,
        version: 0,
        ready: Promise.resolve(undefined),
        release: () => assets.released++,
      } as AssetHandle<unknown>;
    },
  };
  return assets as unknown as Pick<AssetRegistry, "acquire"> & {
    released: number;
    acquired: string[];
  };
}

/** Toy material stand-ins (acquired and released counts). */
function fakeMaterials(): DecalToyMaterials & { references: number } {
  const material = new three.MeshStandardNodeMaterial();
  const toy = {
    references: 0,
    acquireEntry() {
      toy.references++;
      return { handle: { material, uniforms: createToyMaterialUniforms(three) } };
    },
    release(_material: Material) {
      toy.references--;
    },
  };
  return toy;
}

function setup(materialClass: () => "lite" | "full" = () => "full"): {
  sim: Simulation;
  scene: Scene;
  renderer: DecalRenderer;
  materials: ReturnType<typeof fakeMaterials>;
  assets: ReturnType<typeof fakeAssets>;
  opacities: { value: number }[];
  /** The material class of every decal material created, in order. */
  classes: ("lite" | "full")[];
} {
  const sim = createSimulation({ plugins: [createRenderPlugin({ mode: "headless" })] });
  const scene = new three.Scene();
  // A static 20 × 1 × 20 m ground (top at y = 0) and a dynamic crate, as render sync names them.
  const ground = sim.world.spawn({ transform: {} });
  const groundMesh = new three.Mesh(
    new three.BoxGeometry(20, 1, 20),
    new three.MeshStandardNodeMaterial(),
  );
  groundMesh.position.set(0, -0.5, 0);
  groundMesh.userData.entityId = ground.id;
  groundMesh.name = `entity:${ground.id}`;
  scene.add(groundMesh);
  const crate = sim.world.spawn({ transform: {} });
  (crate as unknown as { rigidBody: { kind: string } }).rigidBody = { kind: "dynamic" };
  const crateMesh = new three.Mesh(
    new three.BoxGeometry(1, 1, 1),
    new three.MeshStandardNodeMaterial(),
  );
  crateMesh.position.set(0, 0.5, 0);
  crateMesh.userData.entityId = crate.id;
  scene.add(crateMesh);
  const materials = fakeMaterials();
  const assets = fakeAssets();
  const opacities: { value: number }[] = [];
  const classes: ("lite" | "full")[] = [];
  const renderer = new DecalRenderer({
    three,
    world: sim.world,
    scene,
    materials,
    assets,
    materialClass,
    buildGeometry: buildDecalGeometry,
    createMaterial: (_texture, _uniforms, materialClass) => {
      classes.push(materialClass);
      const material = new three.MeshStandardNodeMaterial();
      const opacity = { value: 1 };
      opacities.push(opacity);
      return { material, opacity: opacity as never, dispose: () => material.dispose() };
    },
  });
  renderer.start();
  return { sim, scene, renderer, materials, assets, opacities, classes };
}

/** The decal meshes in the scene. */
function decalMeshes(scene: Scene): Mesh[] {
  return scene.children.filter((child) => child.name.startsWith("toyart:decal:")) as Mesh[];
}

Deno.test("DecalRenderer: a mesh on the static ground only, placed at World − origin", () => {
  const { sim, scene, renderer, materials } = setup();
  const decal = sim.world.spawn({
    transform: { position: { x: 1000.25, y: 0, z: 2 } },
    decal: { texture: "texture.ok", size: { x: 1, y: 0.5, z: 1 }, order: 3 },
  });
  // The crate sits at render x 0 while the decal is at render x 0.25: the crate is dynamic.
  renderer.update({ x: 1000, y: 0, z: 2 }, "high", 0);
  const mesh = renderer.meshOf(decal.id)!;
  assert(mesh !== null, "built once the texture was ready");
  assertEquals(decalMeshes(scene).length, 1);
  assertEquals([mesh.position.x, mesh.position.y, mesh.position.z], [0.25, 0, 0]);
  assertEquals(mesh.renderOrder, 13);
  assertEquals(renderPassTagOf(mesh), "decal", "tagged for the pass report (M24 §4.2)");
  assertEquals([mesh.castShadow, mesh.receiveShadow], [false, true]);
  const position = mesh.geometry.getAttribute("position");
  assert(position.count >= 6);
  for (let i = 0; i < position.count; i++) {
    assertAlmostEquals(position.getY(i), 0, 1e-6, "on the ground top, not the crate top");
  }
  assertEquals(materials.references, 1);
  renderer.dispose();
  assertEquals(materials.references, 0);
  assertEquals(decalMeshes(scene).length, 0);
});

Deno.test("DecalRenderer: the fade drives opacity; the end of the lifetime despawns the Entity", () => {
  const { sim, scene, renderer, materials, assets, opacities } = setup();
  const decal = sim.world.spawn({
    transform: { position: { x: 3, y: 0, z: 0 } },
    decal: { texture: "texture.ok", opacity: 0.8, lifetimeS: 1, fadeOutS: 1 },
  });
  const origin = { x: 0, y: 0, z: 0 };
  renderer.update(origin, "medium", 0.5);
  const mesh = renderer.meshOf(decal.id)!;
  assertAlmostEquals(opacities[0].value, 0.8, 1e-9);
  renderer.update(origin, "medium", 1);
  assertAlmostEquals(renderer.lifecycle.lifeOf(decal.id)!.fade, 0.5, 1e-9);
  assertAlmostEquals(opacities[0].value, 0.4, 1e-9, "opacity × fade");
  assertEquals(mesh.visible, true);
  renderer.update(origin, "medium", 0.5);
  assertEquals(sim.world.isAlive(decal), false, "despawned outside phases at once");
  assertEquals(renderer.count, 0);
  assertEquals(decalMeshes(scene).length, 0);
  assertEquals(materials.references, 0);
  assertEquals(assets.released, 1);
});

Deno.test("DecalRenderer: a failed texture logs TAE2017 once per Asset and draws nothing", () => {
  const logs = captureLogs();
  try {
    const { sim, renderer } = setup();
    const a = sim.world.spawn({ transform: {}, decal: { texture: "texture.missing" } });
    sim.world.spawn({ transform: {}, decal: { texture: "texture.missing" } });
    renderer.update({ x: 0, y: 0, z: 0 }, "low", 0);
    renderer.update({ x: 0, y: 0, z: 0 }, "low", 0);
    assertEquals(renderer.meshOf(a.id), null);
    const warnings = logs.records.filter((record) => record.code === "TAE2017");
    assertEquals(warnings.length, 1);
    assertEquals(warnings[0].level, "warn");
  } finally {
    logs.dispose();
  }
});

Deno.test("DecalRenderer: an empty texture acquires nothing, logs nothing and draws nothing until set", () => {
  // The editor's Add Component creates a decal with the default texture "": acquiring it logged
  // TAE7001 (Unknown Asset ID) through the registry.
  const logs = captureLogs();
  try {
    const { sim, renderer, assets } = setup();
    const decal = sim.world.spawn({ transform: {}, decal: {} });
    assertEquals(decal.decal!.texture, "");
    renderer.update({ x: 0, y: 0, z: 0 }, "high", 0);
    decal.decal!.size.x = 2;
    renderer.update({ x: 0, y: 0, z: 0 }, "high", 0);
    assertEquals(assets.acquired, []);
    assertEquals(renderer.meshOf(decal.id), null);
    assertEquals(renderer.count, 1, "still tracked: it ages and fades like any decal");
    decal.decal!.texture = "texture.ok";
    renderer.update({ x: 0, y: 0, z: 0 }, "high", 0);
    assertEquals(assets.acquired, ["texture.ok"]);
    assert(renderer.meshOf(decal.id) !== null, "drawn once a texture is set");
    decal.decal!.texture = "";
    renderer.update({ x: 0, y: 0, z: 0 }, "high", 0);
    assertEquals(renderer.meshOf(decal.id), null, "clearing the texture removes the mesh");
    assertEquals([assets.acquired, assets.released], [["texture.ok"], 1]);
    assertEquals(logs.records.filter((record) => record.level !== "debug"), []);
    renderer.dispose();
  } finally {
    logs.dispose();
  }
});

Deno.test("DecalRenderer: a box over nothing retries, then a changed size rebuilds", () => {
  const { sim, renderer } = setup();
  const decal = sim.world.spawn({
    transform: { position: { x: 50, y: 0, z: 0 } },
    decal: { texture: "texture.ok" },
  });
  renderer.update({ x: 0, y: 0, z: 0 }, "high", 0);
  assertEquals(renderer.meshOf(decal.id), null, "no surface at x = 50");
  decal.transform!.position.x = 2;
  decal.decal!.size.x = 2;
  renderer.update({ x: 0, y: 0, z: 0 }, "high", 0);
  assert(renderer.meshOf(decal.id) !== null, "a changed size rebuilds at once");
  renderer.dispose();
});

Deno.test("DecalRenderer: a Quality switch of the material class rebuilds the material", () => {
  let materialClass: "lite" | "full" = "full";
  const { sim, scene, renderer, materials, classes } = setup(() => materialClass);
  const decal = sim.world.spawn({
    transform: { position: { x: 2, y: 0, z: 0 } },
    decal: { texture: "texture.ok" },
  });
  const origin = { x: 0, y: 0, z: 0 };
  renderer.update(origin, "high", 0);
  renderer.update(origin, "high", 0);
  assertEquals(classes, ["full"], "built once while the class holds");
  materialClass = "lite";
  renderer.update(origin, "low", 0);
  assertEquals(classes, ["full", "lite"]);
  assert(renderer.meshOf(decal.id) !== null);
  assertEquals(decalMeshes(scene).length, 1, "the old mesh is gone");
  assertEquals(materials.references, 1, "the old toy material entry was released");
  renderer.dispose();
});

Deno.test("the toon decal material: transparent, no depth write, polygon offset, alpha test", () => {
  const style = new StyleUniforms(three);
  const factory = defineDecalMaterialFactory(toyThree(three), style.shared);
  const texture = new (three as unknown as { Texture: new () => Texture }).Texture();
  const handle = factory(texture, createToyMaterialUniforms(three), "full");
  const material = handle.material;
  assertEquals(material.transparent, true);
  assertEquals(material.depthWrite, false);
  assertEquals(material.polygonOffset, true);
  assertEquals(material.polygonOffsetFactor, DECAL_POLYGON_OFFSET.factor);
  assertEquals(material.polygonOffsetUnits, DECAL_POLYGON_OFFSET.units);
  assert(material.alphaTest > 0);
  assert(material.colorNode !== null && material.opacityNode !== null);
  assertEquals(material.userData[KEEPS_FLOOR_BELOW], true);
  handle.opacity.value = 0.25;
  assertEquals(handle.opacity.value, 0.25);
  handle.dispose();
});

Deno.test("DecalHook: loads the renderer on the first decal Entity, not before", async () => {
  const logs = captureLogs(); // no Asset registry here: TAE2017
  const sim = createSimulation({ plugins: [createRenderPlugin({ mode: "headless" })] });
  let loads = 0;
  const hook = new DecalHook({
    three,
    world: sim.world,
    scene: new three.Scene(),
    materials: fakeMaterials(),
    shared: new StyleUniforms(three).shared,
    materialClass: () => "lite",
    load: () => {
      loads++;
      return import("./decal_renderer.ts");
    },
  });
  hook.start();
  hook.update({ x: 0, y: 0, z: 0 }, "high");
  sim.world.spawn({ transform: {} });
  assertEquals(loads, 0);
  assertEquals(hook.renderer, null);
  sim.world.spawn({ transform: {}, decal: { texture: "texture.ok" } });
  sim.world.spawn({ transform: {}, decal: { texture: "texture.ok" } });
  assertEquals(loads, 1);
  await hook.whenLoaded();
  assertEquals(hook.renderer!.count, 2, "decals spawned while loading are picked up");
  hook.dispose();
  assertEquals(hook.renderer, null);
  assertEquals(logs.records.filter((record) => record.code === "TAE2017").length, 1);
  logs.dispose();
});
