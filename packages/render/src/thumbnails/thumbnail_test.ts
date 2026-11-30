/**
 * Building a thumbnail (M08 §14.3) on the real three.js module and the toy fixture: toy shapes and
 * loaded mesh Assets become one group with a bounding sphere; release gives back every material;
 * missing Assets are left out; the view frames the sphere in three-quarter.
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { GeometryCache } from "../backend/geometry_cache.ts";
import { ToyMaterials } from "../backend/materials/toy_materials.ts";
import { modelSyncSetup, three } from "../backend/models/model_sync_kit.ts";
import { StyleUniforms } from "../backend/style_uniforms.ts";
import { viewDirection } from "../editor_view/view_override.ts";
import { buildThumbnail, THUMBNAIL_SIZE_PX, thumbnailView } from "./thumbnail.ts";
import { thumbnailParts } from "./thumbnail_parts.ts";

Deno.test("a mesh part and a loaded model build one group; release frees the materials", async () => {
  const setup = await modelSyncSetup();
  const materials = new ToyMaterials(three, new StyleUniforms(three).shared);
  const ctx = {
    three,
    geometries: new GeometryCache(three),
    materials,
    hulls: setup.sync.hulls,
    assets: setup.assets,
  };
  const parts = [
    ...await thumbnailParts({ mesh: "mesh.char-windup-toy" }, () => Promise.reject()),
    {
      kind: "mesh" as const,
      components: { mesh: { shape: "box", size: { x: 2, y: 1, z: 1 } } },
      position: { x: 3, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      scale: { x: 1, y: 1, z: 1 },
    },
    {
      kind: "model" as const,
      components: { model: { asset: "mesh.unknown" } },
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      scale: { x: 1, y: 1, z: 1 },
    },
  ];
  const built = await buildThumbnail(ctx, parts);
  assertEquals(built.group.children.length, 2, "the unknown Asset is left out");
  assert(built.radius > 1);
  const inUse = () => materials.entries().filter((entry) => entry.references > 0).length;
  assert(inUse() > 0);
  built.release();
  assertEquals(inUse(), 0);
  assertEquals(THUMBNAIL_SIZE_PX, 96);
  setup.simulation.dispose();
});

Deno.test("the thumbnail view looks at the sphere centre from three-quarter", () => {
  const view = thumbnailView({ x: 10, y: 1, z: -4 }, 2);
  const direction = viewDirection({ x: 0, y: 0, z: 0 }, view.yawDeg, view.pitchDeg);
  const toCenter = {
    x: 10 - view.position.x,
    y: 1 - view.position.y,
    z: -4 - view.position.z,
  };
  const distance = Math.hypot(toCenter.x, toCenter.y, toCenter.z);
  assertAlmostEquals(toCenter.x / distance, direction.x, 1e-9);
  assertAlmostEquals(toCenter.y / distance, direction.y, 1e-9);
  assertAlmostEquals(toCenter.z / distance, direction.z, 1e-9);
  assert(view.near < distance - 2 && view.far > distance + 2);
  assertEquals(view.projection, "perspective");
});
