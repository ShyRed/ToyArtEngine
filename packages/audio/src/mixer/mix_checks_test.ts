/**
 * Mixer data checks at the API edge (M14 contract §5.3, §5.4): non-finite or negative duck and
 * snapshot values are dropped with TAE9809 and never reach an AudioParam.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { captureLogs, getLogger } from "@toyart/core";
import type { DuckRule, MixSnapshot } from "../audio_types.ts";
import { FacadeMixer } from "../lifecycle/facade_mixer.ts";
import { resolveAudioOptions } from "../lifecycle/audio_plugin.ts";
import { testRuntime } from "../runtime/runtime_test_support.ts";
import { isValidDuckRule, isValidSnapshot } from "./mix_checks.ts";

const GOOD_RULE: DuckRule = {
  trigger: "voice",
  target: "music",
  amountDb: 6,
  attackS: 0.05,
  releaseS: 0.4,
};

/** Runs `body` and returns the error codes it logged. */
function codesOf(body: () => void): string[] {
  const logs = captureLogs();
  try {
    body();
  } finally {
    logs.dispose();
  }
  return logs.records.map((record) => record.code ?? "");
}

Deno.test("duck rules need play Buses, a finite amount and non-negative finite times", () => {
  assert(isValidDuckRule(GOOD_RULE));
  for (
    const bad of [
      { ...GOOD_RULE, attackS: NaN },
      { ...GOOD_RULE, releaseS: -1 },
      { ...GOOD_RULE, amountDb: Infinity },
      { ...GOOD_RULE, target: "master" },
      { ...GOOD_RULE, trigger: "nope" },
      null,
    ]
  ) {
    assert(!isValidDuckRule(bad), JSON.stringify(bad));
  }
});

Deno.test("snapshot stages need a finite volumeDb and a finite lowpassHz >= 0", () => {
  assert(isValidSnapshot({ buses: { music: { volumeDb: -6, lowpassHz: 800 }, sfx: {} } }));
  assert(!isValidSnapshot({ buses: { music: { volumeDb: NaN } } }));
  assert(!isValidSnapshot({ buses: { music: { volumeDb: -Infinity } } }));
  assert(!isValidSnapshot({ buses: { sfx: { lowpassHz: -5 } } }));
  assert(!isValidSnapshot({ buses: { nope: {} } }));
  assert(!isValidSnapshot({}));
});

Deno.test("game.audio.mixer drops a bad duck rule or snapshot with TAE9809", () => {
  const mixer = new FacadeMixer(undefined, undefined, getLogger("audio"));
  const bad = { buses: { music: { volumeDb: NaN } } } as MixSnapshot;
  const codes = codesOf(() => {
    mixer.setDucking([GOOD_RULE, { ...GOOD_RULE, attackS: NaN }]);
    mixer.defineSnapshot("broken", bad);
  });
  assertEquals(codes, ["TAE9809", "TAE9809"]);
  assertEquals(mixer.ducking, [GOOD_RULE], "the good rule stays");
  let thrown = "";
  try {
    mixer.setSnapshot("broken");
  } catch (error) {
    thrown = (error as { code?: string }).code ?? "";
  }
  assertEquals(thrown, "TAE9806", "the bad snapshot was never defined");
});

Deno.test("AudioOptions.ducking and snapshots drop their bad entries with TAE9809", () => {
  let resolved = {} as ReturnType<typeof resolveAudioOptions>;
  const codes = codesOf(() => {
    resolved = resolveAudioOptions({
      ducking: [{ ...GOOD_RULE, releaseS: -0.1 }, GOOD_RULE],
      snapshots: {
        quiet: { buses: { music: { volumeDb: -12 } } },
        loud: { buses: { music: { volumeDb: Infinity } } },
      },
    }, getLogger("audio"));
  });
  assertEquals(codes, ["TAE9809", "TAE9809"]);
  assertEquals(resolved.ducking, [GOOD_RULE]);
  assertEquals(Object.keys(resolved.snapshots ?? {}), ["quiet"]);
});

Deno.test("with validated rules, plays on the trigger Bus never throw", () => {
  const { runtime } = testRuntime();
  runtime.setRunning(true);
  const mixer = new FacadeMixer(undefined, undefined, getLogger("audio"));
  codesOf(() =>
    mixer.setDucking([{
      trigger: "sfx",
      target: "music",
      amountDb: 6,
      attackS: NaN,
      releaseS: 0.1,
    }])
  );
  runtime.mixer.setDucking(mixer.ducking);
  assert(runtime.play("sfx.boing") !== 0);
});
