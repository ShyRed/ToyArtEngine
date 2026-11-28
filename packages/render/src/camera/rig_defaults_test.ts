import { assertEquals } from "@std/assert";
import { dioramaPreset, storybookPreset } from "@toyart/style";
import { CAMERA_RIG_DEFAULTS } from "./rig_defaults.ts";

Deno.test("CAMERA_RIG_DEFAULTS.sideScroller equals both shipped presets' camera.sideScroller", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    assertEquals({ ...CAMERA_RIG_DEFAULTS.sideScroller }, { ...preset.camera.sideScroller });
  }
});
