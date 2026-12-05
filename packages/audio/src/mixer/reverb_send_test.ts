import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { FakeAudioParam, FakeConvolverNode, FakeGainNode } from "../../testing.ts";
import { createFakeCore } from "../sources/fake_audio_test_support.ts";
import { REVERB_PRESETS } from "./impulse_response.ts";
import { REVERB_CROSSFADE_S, REVERB_IR_CACHE_SIZE, ReverbSend } from "./reverb_send.ts";

/** A param's value once its scheduled ramps have settled. */
function settled(param: FakeAudioParam): number {
  return param.valueAt(60);
}

const feelParams = { decayS: 1.4, preDelayMs: 10, dampingHz: 6000 };

function setup() {
  const core = createFakeCore();
  const before = core.fakeContext.nodes.length;
  const reverb = new ReverbSend(core.context, core.mixer);
  const created = core.fakeContext.nodes.slice(before);
  const convolvers = created.filter((n) => n.kind === "convolver") as FakeConvolverNode[];
  const wets = created.filter((n) => n.kind === "gain") as FakeGainNode[];
  return { core, reverb, convolvers, wets };
}

Deno.test("the reverb send wires input → convolver A/B → wet A/B → return", () => {
  const { core, convolvers, wets } = setup();
  assertEquals(convolvers.length, 2);
  assertEquals(wets.length, 2);
  for (let i = 0; i < 2; i++) {
    assert(core.reverbInputNode.outputs.has(convolvers[i]));
    assertEquals([...convolvers[i].outputs], [wets[i]]);
    assertEquals([...wets[i].outputs], [core.reverbReturnNode]);
    assertEquals(settled(wets[i].gain), 0);
  }
});

Deno.test("a new reverb loads the idle convolver and crossfades; the same one only ramps wet", () => {
  const { reverb, convolvers, wets } = setup();
  reverb.apply("feel", feelParams, 0.14);
  assertEquals(reverb.name, "feel");
  assertEquals(reverb.wet, 0.14);
  assert(convolvers[1].buffer !== null, "the idle convolver got the IR");
  assertEquals(settled(wets[1].gain), 0.14);
  assertEquals(
    (wets[1].gain.timeline.events.at(-1) as { timeConstant: number }).timeConstant,
    REVERB_CROSSFADE_S / 4,
  );

  const eventsBefore = wets[1].gain.timeline.events.length;
  reverb.apply("feel", feelParams, 0.14);
  assertEquals(wets[1].gain.timeline.events.length, eventsBefore, "unchanged: nothing scheduled");
  reverb.apply("feel", feelParams, 0.07);
  assertEquals(settled(wets[1].gain), 0.07);

  reverb.apply("cave", REVERB_PRESETS.cave, 0.3);
  assertEquals(reverb.name, "cave");
  assertEquals(settled(wets[0].gain), 0.3);
  assertEquals(settled(wets[1].gain), 0, "the old reverb fades out");
  assertEquals(convolvers[0].buffer!.numberOfChannels, 2);
  assertEquals(reverb.cachedImpulseResponses, 2);

  // Back to feel: its IR is still in the idle convolver and the cache.
  const feelBuffer = convolvers[1].buffer;
  reverb.apply("feel", feelParams, 0.14);
  assertEquals(convolvers[1].buffer, feelBuffer);
  assertEquals(reverb.cachedImpulseResponses, 2);
});

Deno.test("a third switch within the crossfade waits until the idle convolver is silent", () => {
  const { core, reverb, convolvers, wets } = setup();
  reverb.apply("feel", feelParams, 0.14); // feel → slot 1
  core.fakeContext.setTime(1);
  assert(reverb.apply("cave", REVERB_PRESETS.cave, 0.3)); // cave → slot 0, feel fades out
  const feelBuffer = convolvers[1].buffer;
  core.fakeContext.setTime(1.2);
  assert(wets[1].gain.valueAt(1.2) > 0.01, "the feel reverb still rings");
  assertEquals(reverb.apply("room", REVERB_PRESETS.room, 0.2), false, "the switch waits");
  assertEquals(convolvers[1].buffer, feelBuffer, "the ringing IR is not replaced");
  assertEquals(reverb.name, "cave");
  core.fakeContext.setTime(1 + REVERB_CROSSFADE_S);
  assert(reverb.apply("room", REVERB_PRESETS.room, 0.2), "done once the fade-out ended");
  assertEquals(reverb.name, "room");
  assert(convolvers[1].buffer !== feelBuffer);
  assertAlmostEquals(settled(wets[1].gain), 0.2, 1e-9);
  assertAlmostEquals(settled(wets[0].gain), 0, 1e-9);
});

Deno.test("the IR cache keeps only the most recently used shapes", () => {
  const { core, reverb } = setup();
  for (let i = 0; i < 3 * REVERB_IR_CACHE_SIZE; i++) {
    core.fakeContext.setTime(i);
    assert(reverb.apply("feel", { ...feelParams, decayS: 0.5 + i * 0.05 }, 0.1));
  }
  assertEquals(reverb.cachedImpulseResponses, REVERB_IR_CACHE_SIZE);
});
