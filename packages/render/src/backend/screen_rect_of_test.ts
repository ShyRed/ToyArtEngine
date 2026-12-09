/**
 * `renderer.screenRect` of a render object (M03 contract §8.3): a model group without its own
 * geometry (a Toy Figure: skinned body, hulls and face) gives the union of its meshes' rectangles,
 * so the checklist probes and e2e crops find a figure hero.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { unionRects } from "./screen_rect.ts";
import { screenRectOf } from "./screen_rect_of.ts";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A 90° perspective camera at (0, 0, 5) looking toward -Z. */
const camera = {
  projectionMatrix: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1.002, -1, 0, 0, -0.2002, 0] },
  matrixWorldInverse: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -5, 1] },
  updateMatrixWorld() {},
};

function mesh(min: [number, number, number], max: [number, number, number]) {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  return {
    matrixWorld: { elements: IDENTITY },
    geometry: {
      boundingBox: { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } },
      computeBoundingBox() {},
    },
    updateMatrixWorld() {},
  };
}

Deno.test("a group without geometry spans the union of its meshes' rectangles", () => {
  const body = mesh([-0.5, -1, -0.5], [0.5, 0, 0.5]);
  const head = mesh([-0.25, 0, -0.25], [0.25, 0.75, 0.25]);
  const group = {
    matrixWorld: { elements: IDENTITY },
    updateMatrixWorld() {},
    traverse(visit: (child: unknown) => void) {
      for (const child of [group, body, head]) visit(child);
    },
  };
  const rect = screenRectOf(group, camera as never, 640, 360);
  const parts = [body, head].map((part) => screenRectOf(part, camera as never, 640, 360)!);
  assert(rect !== null, "a figure group has a rectangle");
  assertEquals(rect, unionRects(parts));
  assert(rect.height > parts[0].height, "the head extends the body's rectangle");
});

Deno.test("a group with no meshes, and no rectangles at all, give null", () => {
  const empty = { matrixWorld: { elements: IDENTITY }, updateMatrixWorld() {}, traverse() {} };
  assertEquals(screenRectOf(empty, camera as never, 640, 360), null);
  assertEquals(unionRects([]), null);
  assertEquals(
    unionRects([{ x: 10, y: 20, width: 5, height: 5 }, { x: 0, y: 22, width: 4, height: 10 }]),
    { x: 0, y: 20, width: 15, height: 12 },
  );
});
