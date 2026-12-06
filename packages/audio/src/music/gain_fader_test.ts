/**
 * Gain fades (M15 contract §5.2): an interrupted fade continues from the level reached, also
 * without `AudioParam.cancelAndHoldAtTime` (Firefox lacks it).
 *
 * @module
 */

import { assertAlmostEquals } from "@std/assert";
import { createFakeAudioContext, type FakeGainNode } from "../../testing.ts";
import { GainFader } from "./gain_fader.ts";

/** A fader on a fake gain; `hold` false removes `cancelAndHoldAtTime` from its param. */
function fader(hold: boolean) {
  const context = createFakeAudioContext();
  const node = context.createGain() as FakeGainNode;
  if (!hold) {
    (node.gain as unknown as { cancelAndHoldAtTime?: unknown }).cancelAndHoldAtTime = undefined;
  }
  const param = node.gain as unknown as AudioParam;
  return { context, gain: node.gain, fader: new GainFader(param, context) };
}

for (const hold of [true, false]) {
  Deno.test(`an interrupted fade-in continues from the level at the cut (hold: ${hold})`, () => {
    const { context, gain, fader: layer } = fader(hold);
    layer.fade(1, 0, 2);
    context.setTime(0.5);
    const levelAtCut = layer.levelAt(1);
    layer.fade(0, 1, 1);
    assertAlmostEquals(gain.valueAt(1), levelAtCut, 1e-3, "the cut holds the level reached");
    assertAlmostEquals(gain.valueAt(2.5), 0, 1e-6, "the new fade ends at 0");
  });
}

Deno.test("without cancelAndHoldAtTime the gain ramps from the level now to the cut", () => {
  const { context, gain, fader: layer } = fader(false);
  layer.fade(1, 0, 2);
  context.setTime(0.5);
  const levelNow = layer.levelAt(0.5);
  const levelAtCut = layer.levelAt(1);
  layer.fade(0, 1, 1);
  // Never back to the pre-fade level of 0 between now and the cut.
  for (const timeS of [0.5, 0.6, 0.8, 0.99]) {
    const expected = levelNow + (levelAtCut - levelNow) * (timeS - 0.5) / 0.5;
    assertAlmostEquals(gain.valueAt(timeS), expected, 1e-6, `at ${timeS}`);
  }
});
