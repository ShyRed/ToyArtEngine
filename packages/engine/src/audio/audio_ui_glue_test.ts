/**
 * Caption routing (M14 contract §14, §16.3): speech lines while subtitles are on, sound captions
 * while captions are on, Sound Cue Indicators for spatial `indicate` voices while sound cues are
 * on, loop lines ended by their `durationS: 0` cue, and per-Frame yaw updates that stop when the
 * voice ends.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { CaptionCue } from "@toyart/audio";
import { CaptionRouter } from "./audio_ui_glue.ts";
import { recordingCaptionUi } from "./audio_test_kit.ts";

function cue(extra: Partial<CaptionCue>): CaptionCue {
  return {
    id: 64,
    kind: "sound",
    text: "sandbox.captions.squeak",
    speaker: null,
    durationS: 0.4,
    yaw: null,
    indicate: false,
    ...extra,
  };
}

function router(options: { speech?: boolean; sounds?: boolean; cues?: boolean } = {}) {
  const { ui, record } = recordingCaptionUi();
  const captions = new CaptionRouter();
  captions.attach(ui);
  captions.configureSubtitles({
    size: "medium",
    background: 0.6,
    speech: options.speech ?? true,
    sounds: options.sounds ?? false,
  });
  captions.setSoundCues(options.cues ?? false);
  record.calls.length = 0;
  return { captions, record };
}

Deno.test("the settings reach the widgets", () => {
  const { ui, record } = recordingCaptionUi();
  const captions = new CaptionRouter();
  captions.attach(ui);
  captions.configureSubtitles({ size: "large", background: 0.2, speech: true, sounds: true });
  captions.setSoundCues(true);
  assertEquals(record.calls, ["subtitles.configure", "soundCues.setEnabled true"]);
  assertEquals(record.options[0], { size: "large", background: 0.2, speech: true, sounds: true });
});

Deno.test("speech shows while subtitles are on; sound captions only while captions are on", () => {
  const { captions, record } = router({ speech: true, sounds: false });
  captions.handle(cue({ id: 1, kind: "sound" }));
  captions.handle(cue({ id: 2, kind: "speech", speaker: "sandbox.speakers.bear" }));
  assertEquals(record.calls, ["subtitles.show 2"]);
  assertEquals(record.lines[0], {
    id: 2,
    kind: "speech",
    text: "sandbox.captions.squeak",
    speaker: "sandbox.speakers.bear",
    durationS: 0.4,
  });
  captions.configureSubtitles({ size: "medium", background: 0.6, speech: false, sounds: true });
  record.calls.length = 0;
  captions.handle(cue({ id: 3, kind: "sound" }));
  captions.handle(cue({ id: 4, kind: "speech" }));
  assertEquals(record.calls, ["subtitles.show 3"]);
});

Deno.test("a looping line ends with its durationS 0 cue", () => {
  const { captions, record } = router({ sounds: true });
  captions.handle(cue({ id: 5, durationS: Infinity }));
  captions.handle(cue({ id: 5, durationS: 0 }));
  captions.handle(cue({ id: 6, durationS: 0 })); // never shown: nothing to end
  assertEquals(record.calls, ["subtitles.show 5", "subtitles.end 5"]);
});

Deno.test("spatial indicate voices show a Sound Cue Indicator only while sound cues are on", () => {
  const off = router({ cues: false });
  off.captions.handle(cue({ id: 7, yaw: Math.PI, indicate: true }));
  assertEquals(off.record.calls, []);

  const { captions, record } = router({ cues: true });
  captions.handle(cue({ id: 8, yaw: Math.PI, indicate: true, durationS: 2 }));
  captions.handle(cue({ id: 9, yaw: null, indicate: true })); // not spatial
  captions.handle(cue({ id: 10, yaw: 1, indicate: false }));
  assertEquals(record.calls, ["soundCues.show 8"]);
  assertEquals(record.cues[0], {
    id: 8,
    yaw: Math.PI,
    label: "sandbox.captions.squeak",
    durationS: 2,
  });
  assertEquals(captions.trackedCues, 1);
});

Deno.test("tracked indicators turn with their voice and stop when it ends", () => {
  const { captions, record } = router({ cues: true });
  captions.handle(cue({ id: 11, yaw: 0, indicate: true, durationS: Infinity }));
  captions.handle(cue({ id: 12, yaw: 0, indicate: true }));
  const yaws = new Map<number, number>([[11, 0.5], [12, -1]]);
  captions.updateYaws({ voiceYaw: (id) => yaws.get(id) ?? NaN });
  assertEquals(record.updates, [{ id: 11, yaw: 0.5 }, { id: 12, yaw: -1 }]);
  yaws.delete(12);
  record.updates.length = 0;
  captions.updateYaws({ voiceYaw: (id) => yaws.get(id) ?? NaN });
  assertEquals(record.updates, [{ id: 11, yaw: 0.5 }]);
  assertEquals(captions.trackedCues, 1);
  captions.handle(cue({ id: 11, durationS: 0 }));
  assertEquals(record.calls.at(-1), "soundCues.end 11");
  assertEquals(captions.trackedCues, 0);
  captions.setSoundCues(true);
  captions.handle(cue({ id: 13, yaw: 0, indicate: true }));
  captions.setSoundCues(false);
  assertEquals(captions.trackedCues, 0, "switching sound cues off forgets the indicators");
});

Deno.test("a full tracker keeps the loop and its end cue always ends the indicator", () => {
  const { captions, record } = router({ cues: true });
  captions.handle(cue({ id: 20, yaw: 0, indicate: true, durationS: Infinity }));
  for (let id = 21; id <= 28; id++) captions.handle(cue({ id, yaw: 0, indicate: true }));
  assertEquals(captions.trackedCues, 8);
  const yaws: number[] = [];
  captions.updateYaws({ voiceYaw: (id) => (yaws.push(id), 0) });
  assert(yaws.includes(20), "the loop is still tracked: its indicator keeps turning");
  assert(yaws.includes(28));
  captions.handle(cue({ id: 20, durationS: 0 }));
  assertEquals(record.calls.at(-1), "soundCues.end 20");
  assertEquals(captions.trackedCues, 7);
  // An id no longer tracked (evicted) still ends: the widget may show it.
  captions.handle(cue({ id: 21, durationS: 0 }));
  assertEquals(record.calls.at(-1), "soundCues.end 21");
});
