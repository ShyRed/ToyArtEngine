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
  await bank.prepare(stemsScore(), 1);
  await bank.prepare(stemsScore(), 1);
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
  await bank.prepare(stemsScore(), 1);
  const first = bank.buffer("audio.a-base", 4, "A")!;
  const second = bank.buffer("audio.a-base", 4, "A")!;
  assertAlmostEquals(first.duration, 4, 1e-3);
  assertEquals(first, second, "padded once");
  assertEquals(log.messages.length, 1);
  assert(log.messages[0].includes("TAE9812"));
});

Deno.test("stems of the current and previous generations stay; older ones are dropped", async () => {
  const context = createFakeAudioContext();
  const source = stemSource(context, 4);
  const bank = new StemBank(context.asContext(), source, captureLogger());
  const named = (prefix: string) => ({
    ...stemsScore(prefix),
    sections: stemsScore().sections.map((section) => ({
      ...section,
      stems: Object.fromEntries(
        Object.entries(section.stems!).map(([layer, id]) => [layer, `${id}-${prefix}`]),
      ),
    })),
  });
  await bank.prepare(named("one"), 1);
  bank.retain(1, -1);
  await bank.prepare(named("two"), 2);
  bank.retain(2, 1);
  await bank.prepare(named("three"), 3);
  assertEquals(bank.size, 18, "the playing, the previous and the prepared score");
  bank.retain(3, 2);
  await bank.prepare(named("four"), 4);
  assertEquals(bank.size, 18, "generation 1 is neither retained nor prepared: dropped");
  assertEquals(bank.buffer("audio.a-base-one", 4, "A"), null);
  assert(bank.buffer("audio.a-base-two", 4, "A") !== null);
});

Deno.test("a disposed stem Asset decodes again; dispose forgets everything", async () => {
  const context = createFakeAudioContext();
  const source = stemSource(context, 4);
  const bank = new StemBank(context.asContext(), source, captureLogger());
  await bank.prepare(stemsScore(), 1);
  bank.drop("audio.a-base");
  assertEquals(bank.buffer("audio.a-base", 4, "A"), null);
  await bank.prepare(stemsScore(), 1);
  assertEquals(source.decodes.filter((id) => id === "audio.a-base").length, 2);
  bank.dispose();
  assertEquals(bank.size, 0);
});
