import { assertEquals } from "@std/assert";
import type { ResolvedPlay } from "../runtime/runtime_types.ts";
import { createFakeCore } from "../sources/fake_audio_test_support.ts";
import {
  captionEndCue,
  captionStartCue,
  emitCaptionEnd,
  emitCaptionStart,
} from "./caption_cues.ts";

function play(overrides: Partial<ResolvedPlay>): ResolvedPlay {
  return {
    key: "sfx.squeak",
    bus: "sfx",
    volumeDb: 0,
    playbackRate: 1,
    loop: false,
    priority: 128,
    maxPerKey: 4,
    spatial: null,
    reverbSendDb: 0,
    duckMusicDb: 0,
    delayS: 0,
    fadeInS: 0,
    caption: { text: "sandbox.captions.squeak", speaker: null, kind: "sound" },
    indicate: false,
    ...overrides,
  };
}

const spatial = { entity: null, position: null, refDistance: 2, maxDistance: 30, rolloff: 1 };

Deno.test("captionStartCue carries the caption, duration and (spatial voices only) the yaw", () => {
  assertEquals(captionStartCue(3, play({ caption: null }), 1, null), null);
  assertEquals(captionStartCue(0, play({}), 1, null), null, "not played");
  assertEquals(captionStartCue(3, play({}), 0.4, 0.5), {
    id: 3,
    kind: "sound",
    text: "sandbox.captions.squeak",
    speaker: null,
    durationS: 0.4,
    yaw: null,
    indicate: false,
  });
  const cue = captionStartCue(4, play({ spatial, loop: true, indicate: true }), 2, Math.PI / 2)!;
  assertEquals(cue.durationS, Infinity);
  assertEquals(cue.yaw, Math.PI / 2, "spatial voices keep their yaw");
  assertEquals(cue.indicate, true);
});

Deno.test("loops end with a durationS 0 cue; emit helpers go through the core", () => {
  assertEquals(captionEndCue(5, play({})), null, "one-shots end by themselves");
  assertEquals(captionEndCue(5, play({ loop: true }))!.durationS, 0);
  const core = createFakeCore();
  emitCaptionStart(core, 7, play({ loop: true }), 1, null);
  emitCaptionEnd(core, 7, play({ loop: true }));
  emitCaptionStart(core, 8, play({ caption: null }), 1, null);
  assertEquals(core.captions.map((c) => [c.id, c.durationS]), [[7, Infinity], [7, 0]]);
});
