/**
 * The toon material cache is reference counted: materials in use are shared and kept, unused ones
 * are disposed once more than the idle cap pile up (palette changes would otherwise leak).
 *
 * @module
 */

import { assertEquals, assertStrictEquals } from "@std/assert";
import type { Hex } from "@toyart/core";
import { standIn, standInThree } from "./three_stand_in.ts";
import type { MeshStandardNodeMaterial } from "./three_types.ts";
import { ToonMaterials } from "./toon_material.ts";

/** "#000001", "#000002", ... */
function hexOf(index: number): Hex {
  return `#${index.toString(16).padStart(6, "0")}` as Hex;
}

/** Stand-in three whose node materials count their dispose() calls. */
function countingMaterials() {
  const { three, members } = standInThree();
  const disposed: unknown[] = [];
  members.MeshStandardNodeMaterial = class {
    constructor() {
      const material = standIn();
      material.dispose = () => disposed.push(material);
      return material;
    }
  };
  return { three, disposed };
}

Deno.test("acquire shares one material per family and color; release keeps it for reuse", () => {
  const { three, disposed } = countingMaterials();
  const materials = new ToonMaterials(three);
  const first = materials.acquire("vinyl", hexOf(1));
  assertStrictEquals(materials.acquire("vinyl", hexOf(1)), first);
  materials.release(first);
  materials.release(first);
  assertStrictEquals(materials.acquire("vinyl", hexOf(1)), first, "an idle material is reused");
  assertEquals(disposed.length, 0);
  materials.dispose();
  assertEquals(disposed.length, 1);
});

Deno.test("unused materials are disposed once more than 64 pile up; used ones stay", () => {
  const { three, disposed } = countingMaterials();
  const materials = new ToonMaterials(three);
  const kept = materials.acquire("felt", hexOf(0));
  let previous: MeshStandardNodeMaterial = kept;
  // One mesh whose color changes 200 times (a palette tween or repeated style overrides).
  for (let index = 1; index <= 200; index++) {
    const next = materials.acquire("vinyl", hexOf(index));
    if (previous !== kept) materials.release(previous);
    previous = next;
  }
  assertEquals(materials.size <= 66, true, `cache size ${materials.size}`);
  assertEquals(disposed.includes(kept), false);
  assertEquals(disposed.includes(previous), false);
  materials.dispose();
});
