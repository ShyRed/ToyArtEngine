import { assertAlmostEquals, assertEquals } from "@std/assert";
import { multiplyMatrices, projectBoundsToRect } from "./screen_rect.ts";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** A perspective projection (three's makePerspective, column-major). */
function perspective(fovDeg: number, aspect: number, near: number, far: number): number[] {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  return [
    f / aspect,
    0,
    0,
    0,
    0,
    f,
    0,
    0,
    0,
    0,
    -(far + near) / (far - near),
    -1,
    0,
    0,
    (-2 * far * near) / (far - near),
    0,
  ];
}

/** A camera at (0, 0, distance) looking toward -Z: view = translate(0, 0, -distance). */
function viewAt(distance: number): number[] {
  return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -distance, 1];
}

function viewProjection(fovDeg: number, aspect: number, distance: number) {
  return multiplyMatrices(
    perspective(fovDeg, aspect, 0.1, 100),
    viewAt(distance),
    new Float64Array(16),
  );
}

Deno.test("projectBoundsToRect: a centered unit cube projects to a centered square", () => {
  // FOV 90° at distance 2: the front face (z = 0.5) spans ±0.5 / 1.5 of the half height.
  const rect = projectBoundsToRect(
    { x: -0.5, y: -0.5, z: -0.5 },
    { x: 0.5, y: 0.5, z: 0.5 },
    IDENTITY,
    viewProjection(90, 1, 2),
    600,
    600,
  );
  if (rect === null) throw new Error("expected a rect");
  const half = (0.5 / 1.5) * 300;
  assertAlmostEquals(rect.x, 300 - half, 1e-6);
  assertAlmostEquals(rect.width, 2 * half, 1e-6);
  assertAlmostEquals(rect.y, 300 - half, 1e-6);
});

Deno.test("projectBoundsToRect: top-left origin (an object above the center has a small y)", () => {
  const model = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.6, 0, 1]; // translated up
  const rect = projectBoundsToRect(
    { x: -0.1, y: -0.1, z: -0.1 },
    { x: 0.1, y: 0.1, z: 0.1 },
    model,
    viewProjection(90, 16 / 9, 2),
    640,
    360,
  );
  if (rect === null) throw new Error("expected a rect");
  assertEquals(rect.y + rect.height < 180, true);
});

Deno.test("projectBoundsToRect: behind the camera or off screen gives null; partly off screen clamps", () => {
  const behind = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 5, 1];
  const vp = viewProjection(60, 1, 2);
  assertEquals(
    projectBoundsToRect({ x: -1, y: -1, z: -1 }, { x: 1, y: 1, z: 1 }, behind, vp, 100, 100),
    null,
  );
  const farRight = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 50, 0, 0, 1];
  assertEquals(
    projectBoundsToRect({ x: -1, y: -1, z: -1 }, { x: 1, y: 1, z: 1 }, farRight, vp, 100, 100),
    null,
  );
  const big = projectBoundsToRect(
    { x: -9, y: -0.1, z: -0.1 },
    { x: 9, y: 0.1, z: 0.1 },
    IDENTITY,
    vp,
    100,
    100,
  );
  assertEquals(big?.x, 0);
  assertEquals(big?.width, 100);
});
