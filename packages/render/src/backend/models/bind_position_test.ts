/**
 * `toyBindPosition` (M04 §12.4) on the quantized skinned fixture with three primitives (the
 * importer's output for the sandbox toy): every value lies in the unit box [-0.5, 0.5]³ and equals
 * a raw source position mapped the same way within 0.2 mm / bounds size, so quantized units never
 * leak and patterns stick to the skin.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { meshesOf } from "../assets/mesh_loader.ts";
import type { AnyAttribute, TraversableObject } from "../three_types_skinning.ts";
import { addUnitBindPositions, toUnitBox } from "./bind_position.ts";
import {
  loadFixtureAsset,
  rawFixtureBounds,
  rawFixturePositions,
  three,
} from "./model_test_kit.ts";

Deno.test("toyBindPosition of the quantized skinned toy: unit box, within 0.2 mm of the raw source", async () => {
  const asset = await loadFixtureAsset();
  const bounds = await rawFixtureBounds();
  const raw = (await rawFixturePositions()).map((list) => toUnitBox(list, bounds));
  const allRaw = new Float32Array(raw.reduce((n, list) => n + list.length, 0));
  let offset = 0;
  for (const list of raw) {
    allRaw.set(list, offset);
    offset += list.length;
  }
  const size = Math.max(
    bounds.max.x - bounds.min.x,
    bounds.max.y - bounds.min.y,
    bounds.max.z - bounds.min.z,
  );
  const tolerance = 0.0002 / size;
  const meshes = meshesOf(asset.scene as TraversableObject);
  assertEquals(meshes.length, 3);
  let checked = 0;
  for (const mesh of meshes) {
    const bind = mesh.geometry.attributes.toyBindPosition as AnyAttribute;
    for (let i = 0; i < bind.count; i++) {
      const x = bind.getX(i), y = bind.getY(i), z = bind.getZ(i);
      for (const value of [x, y, z]) assert(value >= -0.501 && value <= 0.501, `${value}`);
      let best = Infinity;
      for (let j = 0; j < allRaw.length; j += 3) {
        const d = Math.max(
          Math.abs(allRaw[j] - x) * (bounds.max.x - bounds.min.x),
          Math.abs(allRaw[j + 1] - y) * (bounds.max.y - bounds.min.y),
          Math.abs(allRaw[j + 2] - z) * (bounds.max.z - bounds.min.z),
        ) / size;
        if (d < best) best = d;
        if (best <= tolerance) break;
      }
      assert(best <= tolerance, `vertex ${i} of ${mesh.name}: ${best} > ${tolerance}`);
      checked++;
    }
  }
  assert(checked > 1000, `${checked}`);
});

Deno.test("cached unit geometries get toyBindPosition equal to their position", () => {
  const geometry = new three.BoxGeometry(1, 1, 1);
  addUnitBindPositions(three, geometry);
  const typed = geometry as unknown as { attributes: Record<string, AnyAttribute> };
  const position = typed.attributes.position;
  const bind = typed.attributes.toyBindPosition;
  for (let i = 0; i < position.count; i++) {
    assertAlmostEquals(bind.getX(i), position.getX(i), 0);
    assertAlmostEquals(bind.getY(i), position.getY(i), 0);
    assertAlmostEquals(bind.getZ(i), position.getZ(i), 0);
  }
});
