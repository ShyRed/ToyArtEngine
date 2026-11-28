import { assertEquals } from "@std/assert";
import { dioramaPreset, storybookPreset, styleChannel } from "@toyart/style";
import { styleVectorOf } from "../post/style_vector_fixture.ts";
import { cameraStyleFromVector, createCameraStyleValues } from "./camera_params.ts";
import { CAMERA_RIG_DEFAULTS } from "./rig_defaults.ts";

Deno.test("cameraStyleFromVector: every camera number of both shipped presets", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    const values = cameraStyleFromVector(styleVectorOf(preset), createCameraStyleValues());
    const camera = preset.camera;
    assertEquals(
      [values.pitchDeg, values.yawDeg, values.rollDeg, values.fovDeg, values.distance],
      [camera.pitchDeg, camera.yawDeg, camera.rollDeg, camera.fovDeg, camera.distance],
    );
    assertEquals(values.follow, { ...camera.follow });
    assertEquals(values.deadZone, { ...camera.deadZone });
    assertEquals([values.near, values.far, values.targetHeight, values.shakeScale], [
      camera.near,
      camera.far,
      camera.targetHeight,
      camera.shakeScale,
    ]);
    assertEquals(values.sideScroller, {
      ...camera.sideScroller,
      follow: { ...camera.sideScroller.follow },
    });
  }
});

Deno.test("createCameraStyleValues: the shipped numbers before the first Frame", () => {
  const vector = styleVectorOf("diorama");
  assertEquals(createCameraStyleValues(), cameraStyleFromVector(vector, createCameraStyleValues()));
});

Deno.test("cameraStyleFromVector: a changed channel reaches the rig values", () => {
  const vector = styleVectorOf("storybook");
  vector[styleChannel("camera.sideScroller.distance")] = 42;
  vector[styleChannel("camera.yawDeg")] = 15;
  const values = cameraStyleFromVector(vector, createCameraStyleValues());
  assertEquals(values.sideScroller.distance, 42);
  assertEquals(values.yawDeg, 15);
  assertEquals(CAMERA_RIG_DEFAULTS.sideScroller.distance, 30, "defaults stay untouched");
});
