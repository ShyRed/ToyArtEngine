/**
 * The split of the audio error catalogs: errors only the lazy runtime raises live in the runtime
 * catalog, so their texts stay out of a Game's eager chunks.
 */

import { assert, assertEquals } from "@std/assert";
import { audioErrorTemplates } from "./audio_errors.ts";
import { audioRuntimeErrorTemplates } from "./audio_runtime_errors.ts";

/** Codes raised only by lazily loaded runtime modules (M14 §18; M15 music). */
const RUNTIME_ONLY_CODES = [
  "TAE9803",
  "TAE9805",
  "TAE9807",
  "TAE9808",
  "TAE9810",
  "TAE9811",
  "TAE9812",
];

Deno.test("runtime-only audio errors are in the runtime catalog, not the eager one", () => {
  const eager = new Set<string>(
    Object.values(audioErrorTemplates).map((template) => template.code),
  );
  const runtime = Object.values(audioRuntimeErrorTemplates).map((template) => template.code);
  assertEquals(runtime.sort(), [...RUNTIME_ONLY_CODES].sort());
  for (const code of RUNTIME_ONLY_CODES) assert(!eager.has(code), `${code} is eager`);
});

Deno.test("the eager facade keeps the music errors it throws itself", () => {
  assertEquals(audioErrorTemplates.notAMidiAsset.code, "TAE9813");
  assertEquals(audioErrorTemplates.musicNotAnAsset.code, "TAE9804");
});
