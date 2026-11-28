import { assert, assertEquals } from "@std/assert";
import { srgbToLinear } from "../vector/oklab.ts";
import { COLOR_VISION_MATRICES, simulateColorVision } from "./color_vision.ts";

Deno.test("Machado 2009 severity-1 matrices: rows sum to 1", () => {
  for (const matrix of Object.values(COLOR_VISION_MATRICES)) {
    for (let row = 0; row < 3; row++) {
      const sum = matrix[row * 3] + matrix[row * 3 + 1] + matrix[row * 3 + 2];
      assert(Math.abs(sum - 1) < 1e-5, String(sum));
    }
  }
});

Deno.test("white, black and grays are unchanged", () => {
  for (const kind of ["protanopia", "deuteranopia"] as const) {
    for (const gray of ["#FFFFFF", "#000000", "#808080", "#3A3A3A"] as const) {
      assertEquals(simulateColorVision(gray, kind), gray, `${kind} ${gray}`);
    }
  }
});

Deno.test("the matrix is applied in linear sRGB and clamped", () => {
  // Pure red under protanopia: linear (0.152286, 0.114503, 0) before encoding; blue clamps at 0.
  const red = simulateColorVision("#FF0000", "protanopia");
  const g = Number.parseInt(red.slice(3, 5), 16) / 255;
  assert(Math.abs(srgbToLinear(g) - 0.114503) < 0.004, red);
  assertEquals(red.slice(5), "00");
  // Red and green collapse toward the same hue under deuteranopia (both yellowish).
  const r = simulateColorVision("#E8333B", "deuteranopia");
  const green = simulateColorVision("#2E9E4F", "deuteranopia");
  assert(Number.parseInt(r.slice(1, 3), 16) > Number.parseInt(r.slice(5, 7), 16));
  assert(Number.parseInt(green.slice(1, 3), 16) > Number.parseInt(green.slice(5, 7), 16) - 40);
});
