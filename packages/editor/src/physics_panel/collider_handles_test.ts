/**
 * Collider size handles (M08 §15.2): handle placement with transform and offset, and resizing.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { quat } from "@toyart/core";
import { closestAlongLine, colliderHandles, resizeCollider, rotate } from "./collider_handles.ts";

const pose = {
  position: { x: 10, y: 0, z: 0 },
  rotation: quat.identity(),
  scale: { x: 1, y: 1, z: 1 },
  offset: { x: 0, y: 0, z: 0 },
};

Deno.test("a box has one handle per face at half its size", () => {
  const handles = colliderHandles({ kind: "box", size: { x: 2, y: 4, z: 6 } }, pose);
  assertEquals(handles.map((handle) => handle.id), [
    "box+x",
    "box-x",
    "box+y",
    "box-y",
    "box+z",
    "box-z",
  ]);
  assertEquals(handles[0].position, { x: 11, y: 0, z: 0 });
  assertEquals(handles[3].position, { x: 10, y: -2, z: 0 });
  assertEquals(handles[3].direction, { x: 0, y: -1, z: 0 });
});

Deno.test("handles follow rotation, scale and offset", () => {
  const turned = {
    ...pose,
    rotation: quat.fromYaw(quat.identity(), Math.PI / 2),
    scale: { x: 2, y: 1, z: 1 },
    offset: { x: 0.5, y: 0, z: 0 },
  };
  const [radius] = colliderHandles({ kind: "sphere", radius: 1 }, turned);
  // Local (1.5, 0, 0) scaled to (3, 0, 0), yawed +90 deg (toward -Z).
  assertAlmostEquals(radius.position.x, 10, 1e-9);
  assertAlmostEquals(radius.position.z, -3, 1e-9);
  assertAlmostEquals(rotate(turned.rotation, { x: 1, y: 0, z: 0 }).z, -1, 1e-9);
});

Deno.test("dragging a box face moves only that face", () => {
  const result = resizeCollider(
    { kind: "box", size: { x: 2, y: 2, z: 2 } },
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 1, z: 1 },
    "box-x",
    1,
  );
  assertEquals(result.shape, { kind: "box", size: { x: 3, y: 2, z: 2 } });
  assertEquals(result.offset, { x: -0.5, y: 0, z: 0 });
});

Deno.test("sphere and capsule handles resize with limits", () => {
  const one = { x: 1, y: 1, z: 1 };
  const zero = { x: 0, y: 0, z: 0 };
  assertEquals(resizeCollider({ kind: "sphere", radius: 1 }, zero, one, "radius", -5).shape, {
    kind: "sphere",
    radius: 0.01,
  });
  const capsule = { kind: "capsule", height: 2, radius: 0.5 } as const;
  assertEquals(resizeCollider(capsule, zero, one, "height", 0.5).shape, { ...capsule, height: 3 });
  assertEquals(resizeCollider(capsule, zero, one, "height", -2).shape, { ...capsule, height: 1 });
});

Deno.test("closestAlongLine finds the point of a line nearest to a ray", () => {
  const t = closestAlongLine(
    { x: 0, y: 0, z: 0 },
    { x: 1, y: 0, z: 0 },
    { x: 3, y: 5, z: 0 },
    { x: 0, y: -1, z: 0 },
  );
  assertAlmostEquals(t!, 3, 1e-9);
  assertEquals(
    closestAlongLine({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, {
      x: 1,
      y: 0,
      z: 0,
    }),
    null,
  );
});
