/**
 * The start Quality correction of `completeStartCapabilities` (M18 contract §6, §8.3): with
 * `quality: "auto"` and a renderer that fell back to WebGL2, the correction is requested but not
 * awaited, because a Quality switch settles only in a Frame and start() runs it before the loop.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { QualityLevel, Renderer } from "@toyart/render";
import { completeStartCapabilities } from "./browser_platform.ts";
import { createPlatformService } from "./platform_service.ts";

/** A renderer whose Quality switch settles only when a Frame runs (never, in this test). */
function fellBackRenderer(requested: QualityLevel[]): Renderer {
  return {
    backend: "webgl2",
    quality: "high",
    autoQuality: true,
    setQuality(level: QualityLevel): Promise<void> {
      requested.push(level);
      return new Promise<void>(() => {}); // settles in the render.quality system of a Frame
    },
  } as unknown as Renderer;
}

Deno.test("completeStartCapabilities requests the WebGL2 correction without waiting for a Frame", () => {
  const requested: QualityLevel[] = [];
  const platform = createPlatformService(null);
  const result: unknown = completeStartCapabilities({
    platform,
    renderer: fellBackRenderer(requested),
    probe: { webgpu: false, timestampQuery: false },
    view: {} as Window,
    predictedQuality: "high",
  });
  assertEquals(result, undefined, "returns synchronously, so start() can reach the Frame loop");
  assertEquals(requested, ["medium"], "auto high is lowered to medium on WebGL2");
  assertEquals(platform.capabilities.backend, "webgl2");
});
