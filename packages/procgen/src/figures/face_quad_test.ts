import { assert, assertAlmostEquals } from "@std/assert";
import { faceQuadOf, faceSurfacePoint, HEAD_SCALE } from "./face_quad.ts";

Deno.test("the Face Decal hugs the head ellipsoid just above its surface", () => {
  const radius = 0.2;
  const centerY = 0.85;
  const quad = faceQuadOf(centerY, radius);
  const out = new Float64Array(6);
  for (const [u, v] of [[0.5, 0.5], [0, 0], [1, 1], [0, 1], [0.25, 0.7]]) {
    faceSurfacePoint(quad, u, v, out);
    const [x, y, z, nx, ny, nz] = out;
    const e = (x / (radius * HEAD_SCALE.x)) ** 2 + ((y - centerY) / (radius * HEAD_SCALE.y)) ** 2 +
      (z / (radius * HEAD_SCALE.z)) ** 2;
    assert(e > 1 && e < 1.06, `(${u}, ${v}) is just outside the head: ${e}`);
    assertAlmostEquals(Math.hypot(nx, ny, nz), 1, 1e-9);
    assert(nz > 0, "faces forward");
  }
  faceSurfacePoint(quad, 1, 0.5, out);
  assert(out[0] > 0, "u = 1 is the figure's left (+X)");
});
