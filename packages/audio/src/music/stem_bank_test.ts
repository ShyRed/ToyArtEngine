/**
 * Stems before their score starts (M15 contract §5.4): decoded once in `prepare`, and a stem
 * shorter than its section padded with silence after one TAE9812 warning.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createFakeAudioContext } from "../../testing.ts";
import { captureLogger, stemsScore } from "./music_test_support.ts";
import { StemBank } from "./stem_bank.ts";

/** A stem source with buffers of the given lengths; counts decodes. */
function stemSource(context: ReturnType<typeof createFakeAudioContext>, seconds: number) {
  const decodes: string[] = [];
  return {
    decodes,
    assetBuffer(id: string) {
      decodes.push(id);
      const rate = context.sampleRate;
      return Promise.resolve(
        context.asContext().createBuffer(1, Math.round(seconds * rate), rate),
      );
    },
  };
}

Deno.test("prepare decodes every stem once; a long enough stem plays as decoded", async () => {
  const context = createFakeAudioContext();
  const source = stemSource(context, 4);
  const log = captureLogger();
  const bank = new StemBank(context.asContext(), source, log);
  await bank.prepare(stemsScore());
  await bank.prepare(stemsScore());
  assertEquals(source.decodes.length, 6, "three layers of two sections, once each");
  const stem = bank.buffer("audio.a-base", 4, "A")!;
  assertAlmostEquals(stem.duration, 4, 1e-6);
  assertEquals(bank.buffer("audio.unknown", 4, "A"), null);
  assertEquals(log.messages, []);
});

Deno.test("a short stem is padded to its section and warns TAE9812 once", async () => {
  const context = createFakeAudioContext();
  const log = captureLogger();
  const bank = new StemBank(context.asContext(), stemSource(context, 3), log);
  await bank.prepare(stemsScore());
  const first = bank.buffer("audio.a-base", 4, "A")!;
  const second = bank.buffer("audio.a-base", 4, "A")!;
  assertAlmostEquals(first.duration, 4, 1e-3);
  assertEquals(first, second, "padded once");
  assertEquals(log.messages.length, 1);
  assert(log.messages[0].includes("TAE9812"));
});
