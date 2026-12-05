import { assert, assertEquals } from "@std/assert";
import {
  createFakeCore,
  type FakeConvolver,
  type FakeGain,
} from "../sources/fake_audio_test_support.ts";
import { REVERB_PRESETS } from "./impulse_response.ts";
import { REVERB_CROSSFADE_S, ReverbSend } from "./reverb_send.ts";

const feelParams = { decayS: 1.4, preDelayMs: 10, dampingHz: 6000 };

function setup() {
  const core = createFakeCore();
  const reverb = new ReverbSend(core.context, core.mixer);
  const convolvers = core.fakeContext.created.filter((n) =>
    n.kind === "convolver"
  ) as FakeConvolver[];
  const wets = core.fakeContext.created.filter((n) => n.kind === "gain") as FakeGain[];
  return { core, reverb, convolvers, wets };
}

Deno.test("the reverb send wires input → convolver A/B → wet A/B → return", () => {
  const { core, convolvers, wets } = setup();
  assertEquals(convolvers.length, 2);
  assertEquals(wets.length, 2);
  for (let i = 0; i < 2; i++) {
    assert(core.reverbInputNode.connections.includes(convolvers[i]));
    assertEquals(convolvers[i].connections, [wets[i]]);
    assertEquals(wets[i].connections, [core.reverbReturnNode]);
    assertEquals(wets[i].gain.value, 0);
  }
});

Deno.test("a new reverb loads the idle convolver and crossfades; the same one only ramps wet", () => {
  const { reverb, convolvers, wets } = setup();
  reverb.apply("feel", feelParams, 0.14);
  assertEquals(reverb.name, "feel");
  assertEquals(reverb.wet, 0.14);
  assert(convolvers[1].buffer !== null, "the idle convolver got the IR");
  assertEquals(wets[1].gain.value, 0.14);
  assertEquals(wets[1].gain.events.at(-1)!.timeConstant, REVERB_CROSSFADE_S / 4);

  const eventsBefore = wets[1].gain.events.length;
  reverb.apply("feel", feelParams, 0.14);
  assertEquals(wets[1].gain.events.length, eventsBefore, "unchanged: nothing scheduled");
  reverb.apply("feel", feelParams, 0.07);
  assertEquals(wets[1].gain.value, 0.07);

  reverb.apply("cave", REVERB_PRESETS.cave, 0.3);
  assertEquals(reverb.name, "cave");
  assertEquals(wets[0].gain.value, 0.3);
  assertEquals(wets[1].gain.value, 0, "the old reverb fades out");
  assertEquals(convolvers[0].buffer!.numberOfChannels, 2);
  assertEquals(reverb.cachedImpulseResponses, 2);

  // Back to feel: its IR is still in the idle convolver and the cache.
  const feelBuffer = convolvers[1].buffer;
  reverb.apply("feel", feelParams, 0.14);
  assertEquals(convolvers[1].buffer, feelBuffer);
  assertEquals(reverb.cachedImpulseResponses, 2);
});
