import { assert, assertAlmostEquals } from "@std/assert";
import { roundedBox } from "./primitives/rounded_box.ts";
import { applyToyShading, applyVertexAo, applyVerticalGradient } from "./shading.ts";

const column = () =>
  roundedBox({ slot: "cream", family: "clay", size: { x: 0.5, y: 2, z: 0.5 }, radius: 0 });

function shadeAt(mesh: ReturnType<typeof column>, predicate: (y: number) => boolean): number[] {
  const out: number[] = [];
  for (let v = 0; v < mesh.shade.length; v++) {
    if (predicate(mesh.positions[v * 3 + 1])) out.push(mesh.shade[v]);
  }
  return out;
}

Deno.test("applyVerticalGradient darkens the bottom and lightens the top", () => {
  const shaded = applyVerticalGradient(column());
  for (const shade of shadeAt(shaded, (y) => y < 1e-6)) assertAlmostEquals(shade, 0.9, 1e-6);
  for (const shade of shadeAt(shaded, (y) => y > 2 - 1e-6)) assertAlmostEquals(shade, 1.06, 1e-6);
  const custom = applyVerticalGradient(column(), { top: 0, bottom: 0 });
  assert(custom.shade.every((shade) => Math.abs(shade - 1) < 1e-6));
});

Deno.test("applyVertexAo darkens near the ground and leaves the top alone", () => {
  const shaded = applyVertexAo(column(), { strength: 0.5, aoHeight: 0.5 });
  for (const shade of shadeAt(shaded, (y) => y < 1e-6)) assert(shade < 0.7, String(shade));
  for (const shade of shadeAt(shaded, (y) => y > 2 - 1e-6)) assertAlmostEquals(shade, 1);
  const none = applyVertexAo(column(), { strength: 0 });
  assert(none.shade.every((shade) => shade === 1));
});

Deno.test("applyToyShading keeps shade within 0.5..1.5", () => {
  const shaded = applyToyShading(column());
  assert(shaded.shade.every((shade) => shade >= 0.5 && shade <= 1.5));
});
