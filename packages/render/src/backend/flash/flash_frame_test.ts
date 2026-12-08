/**
 * The flash frame's readback step (M18 §13.7): after each drawn Frame it starts the probe's
 * readback and feeds fresh measurements to the guard, unless automation turned the readback off
 * (`?luminanceGuard=0`, the `setLuminanceReadback` engine seam).
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { PostUniforms } from "../post/post_uniforms.ts";
import { FlashFrame, type FlashSource } from "./flash_frame.ts";
import type { GuardInput } from "./flash_guard.ts";
import { createScreenFlashState } from "./flash_overlay.ts";

type Uniforms = Pick<PostUniforms, "flashColor" | "flashAlpha" | "guardWeight" | "guardCeiling">;

function source(luminanceReadback: boolean): FlashSource {
  return {
    flashState: createScreenFlashState(),
    mutableFlashStats: {
      requested: 0,
      suppressed: 0,
      guardOnsets: 0,
      guardDamped: 0,
      outputOnsetsMaxPerSecond: 0,
    },
    readNow: (out) => {
      out.nowMs = 0;
    },
    luminanceReadback,
  };
}

/** A probe that counts readbacks and always has a fresh, bright measurement. */
function countingProbe() {
  const probe = {
    readbacks: 0,
    fresh: true,
    sample: { nowMs: 0, inputL: 0.9, outputL: 0.9 } as GuardInput,
    measure(_frame: Readonly<Pick<GuardInput, "nowMs">>) {
      probe.readbacks++;
    },
  };
  return probe;
}

const uniforms = {} as Uniforms; // afterDraw writes no uniform

Deno.test("afterDraw starts a readback and consumes the fresh measurement", () => {
  const frame = new FlashFrame(source(true), uniforms, () => {});
  const probe = countingProbe();
  frame.afterDraw(probe);
  assertEquals(probe.readbacks, 1);
  assertEquals(probe.fresh, false, "the guard took the measurement");
});

Deno.test("with the readback off (?luminanceGuard=0) afterDraw reads nothing back", () => {
  const frame = new FlashFrame(source(false), uniforms, () => {});
  const probe = countingProbe();
  frame.afterDraw(probe);
  frame.afterDraw(probe);
  assertEquals(probe.readbacks, 0);
  assertEquals(probe.fresh, true, "the guard measured nothing");
});
