/**
 * Impostor card batches (REN-39; M21 §13) without a GPU: one batch and one card material per
 * species however many cells its cards span (M23 §4.5), a batch left empty for
 * `IMPOSTOR_BATCH_IDLE_FRAMES` removed, species removed whole.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { Any } from "../grass/grass_material.ts";
import { renderPassTagOf } from "../passes/render_pass_tags.ts";
import {
  IMPOSTOR_BATCH_CELL_M,
  IMPOSTOR_BATCH_IDLE_FRAMES,
  ImpostorBatches,
  ImpostorCard,
} from "./impostor_batches.ts";

/** A card at render-space (x, y, z) with card share `fade`. */
function card(x: number, y: number, z: number, fade: number): ImpostorCard {
  const record = new ImpostorCard();
  record.x = x;
  record.y = y;
  record.z = z;
  record.fade = fade;
  return record;
}

class FakeAttribute {
  needsUpdate = false;
  constructor(readonly array: Float32Array, readonly itemSize: number) {}
}

class FakeGeometry {
  instanceCount = 0;
  disposed = false;
  readonly attributes = new Map<string, unknown>();
  setAttribute(name: string, attribute: unknown) {
    this.attributes.set(name, attribute);
  }
  setIndex() {}
  dispose() {
    this.disposed = true;
  }
}

/** A scene that holds its children in a set. */
class FakeScene {
  readonly children = new Set<Any>();
  add(mesh: Any) {
    mesh.parent = this;
    this.children.add(mesh);
  }
}

class FakeMesh {
  name = "";
  visible = true;
  parent: FakeScene | null = null;
  frustumCulled = true;
  castShadow = true;
  receiveShadow = true;
  matrixAutoUpdate = true;
  readonly userData: Record<string, unknown> = {};
  constructor(readonly geometry: FakeGeometry, readonly material: Any) {}
  removeFromParent() {
    this.parent?.children.delete(this);
    this.parent = null;
  }
}

const fakeThree = {
  InstancedBufferGeometry: FakeGeometry,
  BufferAttribute: FakeAttribute,
  InstancedBufferAttribute: FakeAttribute,
  Mesh: FakeMesh,
  TSL: {
    texture: (value: unknown) => ({ value }),
    uniform: (value: unknown) => ({ value }),
  },
};

function setup() {
  const scene = new FakeScene();
  const materials: { disposed: boolean }[] = [];
  const batches = new ImpostorBatches(fakeThree, scene, true, () => {
    const material = { disposed: false, dispose: () => material.disposed = true };
    materials.push(material);
    return material;
  });
  batches.setSpecies("oak#1", { texture: "atlas-oak", radius: 2 });
  batches.setSpecies("bush#2", { texture: "atlas-bush", radius: 1 });
  return { scene, materials, batches };
}

Deno.test("ImpostorBatches: one batch and one card material per species, however many cells (M23 §4.5)", () => {
  const { scene, materials, batches } = setup();
  batches.begin();
  for (let cell = 0; cell < 5; cell++) {
    batches.add("oak#1", card(cell * IMPOSTOR_BATCH_CELL_M + 1, 0, 1, 1));
  }
  batches.add("bush#2", card(1, 0, 1, 1));
  batches.end();
  assertEquals(batches.batchCount, 2, "one draw per species");
  assertEquals(batches.instances, 6);
  assertEquals(materials.length, 2, "two species, two materials, however many cells");
  const oakMeshes = [...scene.children].filter((mesh) => mesh.material === materials[0]);
  assertEquals(oakMeshes.length, 1);
  assertEquals(oakMeshes[0].geometry.instanceCount, 5);
  assertEquals(oakMeshes[0].userData.toyartMaxInstanceScale, 2, "the card radius (M23 §5.2)");
  for (const mesh of scene.children) {
    assertEquals(renderPassTagOf(mesh), "impostor", "tagged for the pass report (M24 §4.2)");
  }
  batches.setSpecies("oak#1", { texture: "atlas-oak-rebaked", radius: 3 });
  assertEquals(materials.length, 2, "a re-bake re-points the uniforms, no new material");
});

Deno.test("ImpostorBatches: a batch empty for IMPOSTOR_BATCH_IDLE_FRAMES Frames is removed", () => {
  const { scene, batches } = setup();
  batches.begin();
  batches.add("oak#1", card(1, 0, 1, 1));
  batches.add("bush#2", card(IMPOSTOR_BATCH_CELL_M + 1, 0, 1, 1));
  batches.end();
  assertEquals(batches.batchCount, 2);
  for (let frame = 0; frame < IMPOSTOR_BATCH_IDLE_FRAMES; frame++) {
    batches.begin();
    batches.add("oak#1", card(1, 0, 1, 1)); // only the oak keeps drawing
    batches.end();
  }
  assertEquals(batches.batchCount, 1, "the idle species' batch is gone");
  assertEquals(scene.children.size, 1);
  assertEquals(batches.instances, 1);
  batches.begin();
  batches.add("bush#2", card(IMPOSTOR_BATCH_CELL_M + 1, 0, 1, 1)); // the bush comes back
  batches.end();
  assertEquals(batches.batchCount, 2);
});

Deno.test("ImpostorBatches: removeSpecies drops its batches and material", () => {
  const { scene, materials, batches } = setup();
  batches.begin();
  batches.add("oak#1", card(1, 0, 1, 1));
  batches.add("bush#2", card(1, 0, 1, 1));
  batches.end();
  batches.removeSpecies("oak#1");
  assertEquals(batches.materialCount, 1);
  assertEquals(batches.batchCount, 1);
  assertEquals(materials[0].disposed, true);
  assertEquals(scene.children.size, 1);
  batches.begin();
  batches.add("oak#1", card(1, 0, 1, 1)); // an unknown species draws nothing
  batches.end();
  assertEquals(batches.instances, 0);
});
