import { assertEquals } from "@std/assert";
import { dioramaPreset } from "./diorama.ts";
import { storybookPreset } from "./storybook.ts";

Deno.test("both shipped presets carry identical camera sections (§3.5, §11.3)", () => {
  assertEquals(storybookPreset.camera, dioramaPreset.camera);
  assertEquals(dioramaPreset.camera.sideScroller.fovDeg, 20);
  assertEquals(dioramaPreset.camera.sideScroller.distance, 30);
  assertEquals(dioramaPreset.camera.shakeScale, 1);
});
