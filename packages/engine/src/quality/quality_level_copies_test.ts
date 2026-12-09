/**
 * The layering keeps audio from importing render, so `AudioQualityLevel` repeats render's
 * `QualityLevel` (M21 §3.1). The engine sees both and keeps them equal at compile time.
 */

import { assertEquals } from "@std/assert";
import type { AudioQualityLevel } from "@toyart/audio";
import type { QualityLevel } from "@toyart/render";

type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true
  : false;

Deno.test("AudioQualityLevel equals render's QualityLevel", () => {
  const same: Equals<AudioQualityLevel, QualityLevel> = true;
  assertEquals(same, true);
});
