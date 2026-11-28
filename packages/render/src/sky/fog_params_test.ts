import { assert, assertEquals } from "@std/assert";
import { styleChannel } from "@toyart/style";
import { styleVectorOf } from "../post/style_vector_fixture.ts";
import { createFogParams, fogFactor, fogParamsFromVector } from "./fog_params.ts";

/** View depths of the ground plane (y = 0) over the image at the framed board camera. */
function groundDepths(distance: number, pitchDeg: number, fovDeg: number): number[] {
  const pitch = (pitchDeg * Math.PI) / 180;
  const tanHalf = Math.tan((fovDeg * Math.PI) / 360);
  const height = distance * Math.sin(pitch);
  const depths: number[] = [];
  for (let sy = -1; sy <= 1; sy += 0.25) {
    // Ray (x, y, -1) in camera space; its world y after pitching down. The horizontal screen
    // position does not change the depth of a ground hit, only the vertical one does.
    const cy = sy * tanHalf;
    const dirY = cy * Math.cos(pitch) - Math.sin(pitch);
    if (dirY >= 0) continue;
    depths.push(height / -dirY); // view depth: the ray parameter at the ground hit
  }
  return depths;
}

Deno.test("fog: the Diorama factor is 0 over the reference framing (distance 28, pitch 52°, FOV 22°)", () => {
  const params = fogParamsFromVector(styleVectorOf("diorama"), createFogParams());
  assertEquals([params.near, params.far], [45, 120]);
  const depths = groundDepths(28, 52, 22);
  assert(depths.length > 0);
  for (const depth of depths) {
    assert(depth > 20 && depth < 40, `ground depth ${depth}`);
    assertEquals(fogFactor(params, depth, 0), 0);
  }
  // Distance haze for far rings still works.
  assert(fogFactor(params, 120, 0) > 0.3);
});

Deno.test("fog: Storybook maxOpacity 0 means no fog anywhere", () => {
  const params = fogParamsFromVector(styleVectorOf("storybook"), createFogParams());
  assertEquals(params.maxOpacity, 0);
  assertEquals(fogFactor(params, 1000, -50), 0);
});

Deno.test("fog: the height factor thickens fog below the base height", () => {
  const vector = styleVectorOf("diorama");
  vector[styleChannel("fog.heightDensity")] = 0.5;
  vector[styleChannel("fog.heightFalloff")] = 1;
  vector[styleChannel("fog.maxOpacity")] = 1;
  const params = fogParamsFromVector(vector, createFogParams());
  const low = fogFactor(params, 1, -2);
  const high = fogFactor(params, 1, 5);
  assertEquals(low, 1); // 0.5 · e² saturates
  assert(high > 0 && high < 0.01);
});
