/**
 * `renderer.pick` (REN-25, M08 §6.1) with three's `Raycaster` on real (CPU) three.js objects, the
 * way the backend's derived objects look: the closest Entity wins, a child mesh maps to its owner,
 * hulls and the selection outline are never hit, invisible and rejected candidates are skipped,
 * and the normal is in World space. Confirms §0.1: `Raycaster` works on `three/webgpu` meshes.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import type { MutableRay } from "../renderer.ts";
import { collectPickableMeshes, type PickCandidate, Picker, worldNormal } from "./pick.ts";
import { screenRayFrom } from "./screen_ray.ts";
import { box, HEIGHT, settle, snapshotOf, three, viewAt, WIDTH } from "./test_support.ts";

const all = () => true;
const DOWN_Z = { x: 0, y: 0, z: -1 };

function candidate(id: number, object: PickCandidate["object"]): PickCandidate {
  return { id: id as EntityId, object, layer: "props" };
}

Deno.test("the closest candidate along the ray is picked, with point, normal and distance", () => {
  const near = candidate(1, box({ x: 0, y: 0, z: -5 }));
  const far = candidate(2, box({ x: 0, y: 0, z: -10 }));
  const hit = new Picker(three).pick([far, near], { x: 0, y: 0, z: 0 }, DOWN_Z, 100, all);
  assert(hit !== null);
  assertEquals(hit.id, 1);
  assertAlmostEquals(hit.distance, 4.5, 1e-9);
  assertAlmostEquals(hit.point.z, -4.5, 1e-9);
  assertAlmostEquals(hit.normal.z, 1, 1e-9);
});

Deno.test("a child mesh maps to its owning Entity; hull and selection children are never hit", () => {
  const root = new three.Group();
  const part = box({ x: 0, y: 0, z: -5 });
  root.add(part);
  const hull = box({ x: 0, y: 0, z: -3 }, 2);
  hull.name = "hull:7";
  root.add(hull);
  const outline = box({ x: 0, y: 0, z: -2 }, 2);
  outline.name = "selection:7";
  part.add(outline);
  settle(root);
  const hit = new Picker(three).pick([candidate(7, root)], { x: 0, y: 0, z: 0 }, DOWN_Z, 100, all);
  assertEquals(hit?.id, 7);
  assertAlmostEquals(hit!.point.z, -4.5, 1e-9, "the part, not the hull or the outline");
  const meshes: PickCandidate["object"][] = [];
  collectPickableMeshes(root, meshes);
  assertEquals(meshes, [part]);
});

Deno.test("invisible objects and rejected candidates are skipped", () => {
  const hidden = box({ x: 0, y: 0, z: -3 });
  hidden.visible = false;
  const locked = candidate(2, box({ x: 0, y: 0, z: -4 }));
  const open = candidate(3, box({ x: 0, y: 0, z: -6 }));
  const hit = new Picker(three).pick(
    [candidate(1, hidden), locked, open],
    { x: 0, y: 0, z: 0 },
    DOWN_Z,
    100,
    (c) => c.id !== 2,
  );
  assertEquals(hit?.id, 3);
  assertEquals(
    new Picker(three).pick([open], { x: 0, y: 0, z: 0 }, DOWN_Z, 3, all),
    null,
    "beyond far",
  );
});

Deno.test("a screen ray through a drawn view picks what is under the cursor", () => {
  const snapshot = snapshotOf(viewAt({ x: 0, y: 0, z: 10 }));
  const left = candidate(1, box({ x: -3, y: 0, z: 0 }));
  const right = candidate(2, box({ x: 3, y: 0, z: 0 }));
  const ray: MutableRay = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
  const picker = new Picker(three);
  const pointAt = (x: number) => {
    assert(screenRayFrom(snapshot, x, HEIGHT / 2, ray));
    return picker.pick([left, right], ray.origin, ray.direction, 200, all)?.id ?? null;
  };
  // Boxes at x ±3, 10 m away, 60° fov, 2:1: ±3 m is ±0.26 of the half width.
  assertEquals(pointAt(WIDTH * (0.5 - 0.13)), 1);
  assertEquals(pointAt(WIDTH * (0.5 + 0.13)), 2);
  assertEquals(pointAt(WIDTH / 2), null);
});

Deno.test("worldNormal applies the inverse transpose (non-uniform scale, mirroring)", () => {
  const mesh = box({ x: 0, y: 0, z: 0 });
  mesh.scale.set(4, 1, 1);
  mesh.rotateZ(Math.PI / 4);
  settle(mesh);
  const out = { x: 0, y: 0, z: 0 };
  // A 45° face of a box stretched along X: the normal leans toward Y more than 45°.
  worldNormal(mesh.matrixWorld.elements, { x: 1, y: 1, z: 0 }, out);
  assertAlmostEquals(Math.hypot(out.x, out.y, out.z), 1, 1e-9);
  const mirrored = box({ x: 0, y: 0, z: 0 });
  mirrored.scale.set(-1, 1, 1);
  settle(mirrored);
  worldNormal(mirrored.matrixWorld.elements, { x: 1, y: 0, z: 0 }, out);
  assertAlmostEquals(out.x, -1, 1e-9);
});
