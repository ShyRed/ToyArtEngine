import { assert, assertAlmostEquals, assertEquals, assertNotEquals } from "@std/assert";
import { traumaShake, zoomPunchFovScale } from "./shake.ts";

function shake() {
  return { offset: { x: 0, y: 0, z: 0 }, rollDeg: 0 };
}

Deno.test("traumaShake: zero trauma gives no offset and no roll", () => {
  const out = shake();
  out.offset.x = 5;
  out.rollDeg = 5;
  traumaShake(out, 0, 1.234, 7);
  assertEquals(out, { offset: { x: 0, y: 0, z: 0 }, rollDeg: 0 });
});

Deno.test("traumaShake: amplitude is at most trauma² × 0.15 m and trauma² × 3°", () => {
  const out = shake();
  for (const trauma of [1, 0.5, 0.2]) {
    const limit = trauma * trauma;
    let largest = 0;
    for (let index = 0; index < 2000; index++) {
      traumaShake(out, trauma, index * 0.0137, 3);
      for (const value of [out.offset.x, out.offset.y, out.offset.z]) {
        assert(Math.abs(value) <= limit * 0.15 + 1e-12, `${value} at trauma ${trauma}`);
        largest = Math.max(largest, Math.abs(value));
      }
      assert(Math.abs(out.rollDeg) <= limit * 3 + 1e-12);
    }
    assert(largest > limit * 0.15 * 0.5, `the shake uses its range (${largest})`);
  }
});

Deno.test("traumaShake: trauma is clamped to 0..1", () => {
  const a = shake();
  const b = shake();
  traumaShake(a, 4, 0.3, 1);
  traumaShake(b, 1, 0.3, 1);
  assertEquals(a, b);
  traumaShake(a, -1, 0.3, 1);
  assertEquals(a.offset, { x: 0, y: 0, z: 0 });
  traumaShake(a, Number.NaN, 0.3, 1);
  assertEquals(a.rollDeg, 0);
});

Deno.test("traumaShake: deterministic for the same seed and time, different for another seed", () => {
  const a = shake();
  const b = shake();
  traumaShake(a, 0.8, 2.5, 11);
  traumaShake(b, 0.8, 2.5, 11);
  assertEquals(a, b);
  traumaShake(b, 0.8, 2.5, 12);
  assertNotEquals(a, b);
});

Deno.test("traumaShake: the noise is continuous and changes at 18 Hz", () => {
  const out = shake();
  traumaShake(out, 1, 1, 5);
  const before = out.offset.x;
  traumaShake(out, 1, 1 + 1e-6, 5);
  assertAlmostEquals(out.offset.x, before, 1e-3, "no jumps between nearby times");
  // On the lattice points (multiples of 1/18 s) the noise takes the hashed lattice values, which
  // differ from point to point.
  const lattice: number[] = [];
  for (let index = 0; index < 18; index++) {
    traumaShake(out, 1, index / 18, 5);
    lattice.push(out.offset.y);
  }
  assert(new Set(lattice).size > 12, "lattice values vary");
});

Deno.test("zoomPunchFovScale: 0 -> 1, 1 -> 0.85, 0.5 -> 0.9625, clamped", () => {
  assertEquals(zoomPunchFovScale(0), 1);
  assertAlmostEquals(zoomPunchFovScale(1), 0.85, 1e-12);
  assertAlmostEquals(zoomPunchFovScale(0.5), 0.9625, 1e-12);
  assertAlmostEquals(zoomPunchFovScale(3), 0.85, 1e-12);
  assertEquals(zoomPunchFovScale(-1), 1);
  assertEquals(zoomPunchFovScale(Number.NaN), 1);
});
