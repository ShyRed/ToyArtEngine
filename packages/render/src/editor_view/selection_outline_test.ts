/**
 * The selection outline (M08 §6.3) on real (CPU) three.js objects: one `selection:<id>` child per
 * mesh of the selected Entity's render object, re-attached when the render object is replaced,
 * removed on deselection, hidden for `capture({ editor: false })`, never picked.
 */

import { assert, assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import type { Object3D } from "../backend/three_types.ts";
import { collectPickableMeshes } from "../picking/pick.ts";
import { box, three } from "../picking/test_support.ts";
import {
  SELECTION_OUTLINE_COLOR,
  SELECTION_OUTLINE_PX,
  SelectionOutline,
} from "./selection_outline.ts";

const ID = 4 as EntityId;

function outlinesOf(object: Object3D): Object3D[] {
  const found: Object3D[] = [];
  const visit = (node: Object3D) => {
    if (node.name.startsWith("selection:")) found.push(node);
    for (const child of node.children) visit(child);
  };
  visit(object);
  return found;
}

Deno.test("selected Entities get one outline child per mesh, named selection:<id>", () => {
  const root = new three.Group();
  root.add(box({ x: 0, y: 0, z: 0 }), box({ x: 1, y: 0, z: 0 }));
  const outline = new SelectionOutline(three);
  outline.set([ID, ID]);
  outline.update((id) => id === ID ? root : undefined, 2);
  const children = outlinesOf(root);
  assertEquals(children.length, 2);
  assertEquals(children[0].name, "selection:4");
  const meshes: Object3D[] = [];
  collectPickableMeshes(root, meshes);
  assertEquals(meshes.length, 2, "outlines are never pick candidates");
  assertEquals(SELECTION_OUTLINE_PX, 2);
  assertEquals(SELECTION_OUTLINE_COLOR, "#FFB020");
  outline.dispose();
});

Deno.test("a replaced render object gets the outline again; deselection removes it", () => {
  const first = box({ x: 0, y: 0, z: 0 });
  const second = box({ x: 0, y: 0, z: 0 });
  let current: Object3D = first;
  const outline = new SelectionOutline(three);
  outline.set([ID]);
  outline.update(() => current, 1);
  assertEquals(outlinesOf(first).length, 1);
  current = second;
  outline.update(() => current, 1);
  assertEquals(outlinesOf(first).length, 0);
  assertEquals(outlinesOf(second).length, 1);
  outline.update(() => current, 1);
  assertEquals(outlinesOf(second).length, 1, "no duplicate while unchanged");
  outline.set([]);
  assertEquals(outlinesOf(second).length, 0);
  outline.dispose();
});

Deno.test("setVisible hides every outline and reports the previous state", () => {
  const mesh = box({ x: 0, y: 0, z: 0 });
  const outline = new SelectionOutline(three);
  outline.set([ID]);
  outline.update(() => mesh, 1);
  assert(outline.setVisible(false));
  assertEquals(outlinesOf(mesh)[0].visible, false);
  assertEquals(outline.setVisible(true), false);
  assertEquals(outlinesOf(mesh)[0].visible, true);
  outline.dispose();
  assertEquals(outlinesOf(mesh).length, 0);
});

Deno.test("a mesh given a new geometry in place gets an outline of the new shape", () => {
  const mesh = box({ x: 0, y: 0, z: 0 });
  const outline = new SelectionOutline(three);
  outline.set([ID]);
  outline.update(() => mesh, 1);
  const sphere = new three.SphereGeometry(0.5, 8, 6);
  (mesh as unknown as { geometry: unknown }).geometry = sphere;
  outline.update(() => mesh, 1);
  const children = outlinesOf(mesh);
  assertEquals(children.length, 1);
  assert((children[0] as unknown as { geometry: unknown }).geometry === sphere);
  outline.dispose();
});

Deno.test("a root that swaps its drawn child (placeholder to model) is outlined again", () => {
  const root = new three.Group();
  const placeholder = box({ x: 0, y: 0, z: 0 });
  root.add(placeholder);
  const outline = new SelectionOutline(three);
  outline.set([ID]);
  outline.update(() => root, 1);
  assertEquals(outlinesOf(root).length, 1);
  placeholder.removeFromParent();
  const model = box({ x: 0, y: 0, z: 0 });
  root.add(model);
  outline.update(() => root, 1);
  assertEquals(outlinesOf(root).length, 1);
  assertEquals(outlinesOf(model).length, 1);
  assertEquals(outlinesOf(placeholder).length, 0);
  outline.dispose();
});

Deno.test("an object selected before it had meshes is outlined once they appear", () => {
  const root = new three.Group();
  const outline = new SelectionOutline(three);
  outline.set([ID]);
  outline.update(() => root, 1);
  assertEquals(outlinesOf(root).length, 0);
  root.add(box({ x: 0, y: 0, z: 0 }));
  outline.update(() => root, 1);
  assertEquals(outlinesOf(root).length, 1);
  outline.dispose();
});
