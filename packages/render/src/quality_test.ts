import { assertEquals } from "@std/assert";
import { qualitySettings } from "./quality.ts";

Deno.test("qualitySettings: high caps the pixel ratio at 2 and uses 2048 shadow maps and 8 lights", () => {
  assertEquals(qualitySettings("high"), {
    pixelRatioCap: 2,
    shadowMapSize: 2048,
    maxLocalLights: 8,
  });
});

Deno.test("qualitySettings: medium uses 1.5, 1024 and 4", () => {
  assertEquals(qualitySettings("medium"), {
    pixelRatioCap: 1.5,
    shadowMapSize: 1024,
    maxLocalLights: 4,
  });
});

Deno.test("qualitySettings: low turns shadow maps off and lights one local light", () => {
  assertEquals(qualitySettings("low"), { pixelRatioCap: 1, shadowMapSize: 0, maxLocalLights: 1 });
});

Deno.test("qualitySettings: the returned settings are frozen and shared", () => {
  const high = qualitySettings("high");
  assertEquals(Object.isFrozen(high), true);
  assertEquals(qualitySettings("high") === high, true);
});
