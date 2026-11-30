/**
 * The View Override (M08 §8.1): camera orientation from yaw and pitch (core yaw convention, no
 * singularity looking straight down), perspective and real orthographic projections, sanitized
 * numbers, the game camera's view for `currentView()`, the editor layer and editor hiding in
 * culling, and orthographic depths in the projection snapshot.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { cullByLayer } from "../backend/culling.ts";
import type { DrawnSlot } from "../backend/render_sync_types.ts";
import { isLayerVisible } from "../culling/layer_culling.ts";
import { snapshotOf, three, viewAt } from "../picking/test_support.ts";
import { EditorVisibility } from "./editor_hidden.ts";
import {
  applyOrthographicView,
  sanitizeView,
  setViewQuaternion,
  viewDirection,
  viewOfGameCamera,
} from "./view_override.ts";

interface Vector3Like {
  x: number;
  y: number;
  z: number;
  applyQuaternion(q: unknown): Vector3Like;
}
const Vector3 = (three as unknown as {
  Vector3: new (x: number, y: number, z: number) => Vector3Like;
}).Vector3;
const Quaternion = (three as unknown as {
  Quaternion: new () => { set(x: number, y: number, z: number, w: number): unknown };
}).Quaternion;

function forwardOf(yawDeg: number, pitchDeg: number): Vector3Like {
  const q = new Quaternion();
  setViewQuaternion(q, yawDeg, pitchDeg);
  return new Vector3(0, 0, -1).applyQuaternion(q);
}

Deno.test("the orientation looks along viewDirection for every yaw and pitch", () => {
  for (const yaw of [0, 35, 90, -120, 180]) {
    for (const pitch of [0, 30, 89, 90, -45]) {
      const forward = forwardOf(yaw, pitch);
      const expected = viewDirection({ x: 0, y: 0, z: 0 }, yaw, pitch);
      assertAlmostEquals(forward.x, expected.x, 1e-9, `${yaw}/${pitch}`);
      assertAlmostEquals(forward.y, expected.y, 1e-9, `${yaw}/${pitch}`);
      assertAlmostEquals(forward.z, expected.z, 1e-9, `${yaw}/${pitch}`);
    }
  }
  assertAlmostEquals(viewDirection({ x: 0, y: 0, z: 0 }, 90, 0).x, -1, 1e-12, "Front: −X");
  assertAlmostEquals(viewDirection({ x: 0, y: 0, z: 0 }, 0, 90).y, -1, 1e-12, "Top: −Y");
});

Deno.test("orthographic views use the visible height and the aspect", () => {
  const camera = new three.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  applyOrthographicView(
    camera,
    viewAt({ x: 5, y: 1, z: 2 }, { projection: "orthographic", orthoHeight: 12 }),
    2,
    { x: 4, y: 0, z: 0 },
  );
  assertEquals([camera.top, camera.bottom, camera.left, camera.right], [6, -6, -12, 12]);
  assertEquals([camera.position.x, camera.position.y, camera.position.z], [1, 1, 2]);
});

Deno.test("sanitizeView makes every number usable", () => {
  const view = sanitizeView({
    ...viewAt({ x: Number.NaN, y: 0, z: 0 }),
    fovDeg: 500,
    near: -1,
    far: 0,
    orthoHeight: 0,
  });
  assertEquals(view.position.x, 0);
  assertEquals(view.fovDeg, 170);
  assert(view.near > 0 && view.far > view.near && view.orthoHeight > 0);
});

Deno.test("the game camera's view starts the editor camera with the same framing", () => {
  const view = viewOfGameCamera({
    position: { x: 1, y: 2, z: 3 },
    yawDeg: 20,
    pitchDeg: 40,
    fovDeg: 90,
    near: 0.5,
    far: 300,
    viewDistance: 10,
  }, { x: 100, y: 0, z: 0 });
  assertEquals(view.position, { x: 101, y: 2, z: 3 });
  assertEquals([view.yawDeg, view.pitchDeg, view.projection], [20, 40, "perspective"]);
  assertAlmostEquals(view.orthoHeight, 20, 1e-9, "2 · distance · tan(fov / 2)");
});

Deno.test("projection snapshots measure orthographic depth along the view axis", () => {
  const snapshot = snapshotOf(
    viewAt({ x: 0, y: 0, z: 10 }, { projection: "orthographic", near: 1, far: 21 }),
  );
  const out = { x: 0, y: 0, depth: 0 };
  assert(snapshot.projectRelative(0, 0, 0, out));
  assertAlmostEquals(out.depth, 0.45, 1e-9);
  assertEquals(snapshot.projectRelative(0, 0, 20, out), false, "behind the camera");
});

Deno.test("the editor layer shows while a View Override is set; editor-hidden slots are culled", () => {
  assertEquals(isLayerVisible("editor", 5, false, true), true);
  assertEquals(isLayerVisible("debug", 5, false, true), false, "debug stays with the overlay");
  assertEquals(isLayerVisible("editor", 5, false), false);
  const slot = (id: number, layer: DrawnSlot["layer"]) =>
    ({
      id: id as EntityId,
      object: { visible: true },
      worldPosition: { x: 0, y: 0, z: 0 },
      layer,
      hidden: false,
    }) as unknown as DrawnSlot;
  const slots = [slot(1, "props"), slot(2, "editor"), slot(3, "props")];
  const visibility = new EditorVisibility();
  visibility.setHidden([3 as EntityId]);
  visibility.setLocked([1 as EntityId]);
  const shown = cullByLayer(slots, { x: 0, y: 0, z: 0 }, false, 1, true, visibility.hidden);
  assertEquals(shown, 2);
  assertEquals(slots.map((s) => s.object.visible), [true, true, false]);
  assertEquals([1, 2, 3].map((id) => visibility.pickable(id as EntityId)), [false, true, false]);
});
