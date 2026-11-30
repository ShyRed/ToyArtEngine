/**
 * Thumbnail parts (M08 §14.3): a mesh Asset is one model part; a Prefab's `mesh`/`model` entries
 * are placed through `parent`, nested instances and their `$overrides`, and Prefab Variants.
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import {
  composePose,
  mergePatch,
  thumbnailParts,
  type ThumbnailPrefabDocument,
} from "./thumbnail_parts.ts";

const documents: Record<string, ThumbnailPrefabDocument> = {
  "prefab.crate": {
    id: "prefab.crate",
    entities: [
      { id: "root", transform: {}, mesh: { shape: "box", color: "cream" } },
      {
        id: "lid",
        parent: { entity: "root", position: { x: 0, y: 0.5, z: 0 } },
        mesh: { shape: "box", color: "cream" },
      },
    ],
  },
  "prefab.stack": {
    id: "prefab.stack",
    entities: [
      { id: "root", transform: { position: { x: 1, y: 0, z: 0 } } },
      {
        id: "top",
        $prefab: "prefab.crate",
        parent: { entity: "root", position: { x: 0, y: 2, z: 0 } },
        $overrides: { lid: { mesh: { color: "collectible" } } },
      },
      { id: "light", parent: { entity: "root" }, light: { kind: "point" } },
    ],
  },
  "prefab.crate-red": {
    id: "prefab.crate-red",
    base: "prefab.crate",
    entities: [
      { id: "root", mesh: { color: "hazard" } },
      { id: "handle", $add: true, parent: { entity: "root" }, model: { asset: "mesh.handle" } },
    ],
  },
};

const load = (id: string) => Promise.resolve(documents[id]);

Deno.test("a mesh Asset is one model part at the origin", async () => {
  const parts = await thumbnailParts({ mesh: "mesh.toy" }, load);
  assertEquals(parts.length, 1);
  assertEquals(parts[0].kind, "model");
  assertEquals(parts[0].components, { model: { asset: "mesh.toy" } });
});

Deno.test("nested instances are placed through parent and keep their overrides", async () => {
  const parts = await thumbnailParts({ prefab: "prefab.stack" }, load);
  assertEquals(parts.length, 2, "the light entry draws nothing");
  const [root, lid] = parts;
  assertEquals(root.position, { x: 1, y: 2, z: 0 });
  assertEquals(lid.position, { x: 1, y: 2.5, z: 0 });
  assertEquals((lid.components.mesh as { color: string }).color, "collectible");
  assertEquals((root.components.mesh as { color: string }).color, "cream");
});

Deno.test("a Prefab Variant draws its base with patches and added entries", async () => {
  const parts = await thumbnailParts({ prefab: "prefab.crate-red" }, load);
  assertEquals(parts.map((part) => part.kind), ["mesh", "mesh", "model"]);
  assertEquals(parts[0].components.mesh as { color: string; shape: string }, {
    shape: "box",
    color: "hazard",
  });
});

Deno.test("poses compose rotation and scale; patches merge objects and drop nulls", () => {
  const yaw90 = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };
  const pose = composePose(
    { position: { x: 0, y: 0, z: 0 }, rotation: yaw90, scale: { x: 2, y: 2, z: 2 } },
    {
      position: { x: 1, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      scale: { x: 1, y: 1, z: 1 },
    },
  );
  assertAlmostEquals(pose.position.z, -2, 1e-9);
  assertEquals(pose.scale, { x: 2, y: 2, z: 2 });
  assertEquals(mergePatch({ a: { b: 1, c: 2 }, d: 1 }, { a: { c: 3 }, d: null }), {
    a: { b: 1, c: 3 },
  });
});
