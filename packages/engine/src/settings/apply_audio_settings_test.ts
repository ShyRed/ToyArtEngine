/**
 * Applying the M14 settings (contract §15): Bus volumes and mono reach the optional audio target,
 * the subtitle options and the Sound Cue switch reach the optional caption target, each at attach
 * and afterwards only when its value changed; a failing target falls back with TAE9020; a Game
 * without the targets applies nothing for these fields.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { SubtitleOptions } from "@toyart/ui";
import type { SettingsAudioTarget, SettingsCaptionsTarget } from "./apply_settings.ts";
import { DEFAULT_SETTINGS } from "./settings_format.ts";
import { createSettingsStore } from "./settings_store.ts";
import { fakeTarget, recordingStorage } from "./settings_test_kit.ts";

const KEY = "toyart.test.settings";

/** A store over `stored` attached to a fake Game with recording audio and caption targets. */
function attachedWithAudio(stored: Record<string, unknown> | null, failingAudio = false) {
  const storage = recordingStorage(
    stored === null ? {} : { [KEY]: JSON.stringify({ ...DEFAULT_SETTINGS, ...stored }) },
  );
  const logs = captureLogs();
  const audioCalls: { volumes: Record<string, number>; mono: boolean }[] = [];
  const subtitleCalls: SubtitleOptions[] = [];
  const cueCalls: boolean[] = [];
  const audio: SettingsAudioTarget = {
    applySettings(settings) {
      if (failingAudio && settings.mono) throw new Error("no mono stage");
      audioCalls.push({ volumes: { ...settings.volumes }, mono: settings.mono });
    },
  };
  const captions: SettingsCaptionsTarget = {
    configureSubtitles: (options) => void subtitleCalls.push(options),
    setSoundCues: (enabled) => void cueCalls.push(enabled),
  };
  const store = createSettingsStore({ storage, key: KEY });
  store.attach({ ...fakeTarget().target, audio, captions });
  return {
    store,
    audioCalls,
    subtitleCalls,
    cueCalls,
    codes: () => logs.records.map((record) => record.code ?? record.message),
    [Symbol.dispose]() {
      store.dispose();
      logs.dispose();
    },
  };
}

Deno.test("attach applies volumes, mono, the subtitle options and the sound cue switch", () => {
  using game = attachedWithAudio({
    audio: { volumes: { ...DEFAULT_SETTINGS.audio.volumes, sfx: 0.5 }, mono: true },
    accessibility: {
      ...DEFAULT_SETTINGS.accessibility,
      captions: true,
      subtitleSize: "large",
      subtitleBackground: 0.2,
      soundCues: true,
    },
  });
  assertEquals(game.audioCalls, [{
    volumes: { master: 1, music: 0.8, sfx: 0.5, ui: 1, ambience: 1, voice: 1 },
    mono: true,
  }]);
  assertEquals(game.subtitleCalls, [{
    size: "large",
    background: 0.2,
    speech: true,
    sounds: true,
  }]);
  assertEquals(game.cueCalls, [true]);
  assertEquals(game.codes(), []);
});

Deno.test("only changed fields are applied again", () => {
  using game = attachedWithAudio(null);
  game.store.update({ theme: "storybook" });
  assertEquals([game.audioCalls.length, game.subtitleCalls.length, game.cueCalls.length], [
    1,
    1,
    1,
  ]);
  game.store.update({ audio: { volumes: { music: 0.3 } } });
  assertEquals(game.audioCalls.at(-1)!.volumes.music, 0.3);
  assertEquals(game.audioCalls.at(-1)!.volumes.master, 1, "other Buses keep their volume");
  assertEquals([game.subtitleCalls.length, game.cueCalls.length], [1, 1]);
  game.store.update({ accessibility: { subtitleSize: "small" } });
  assertEquals(game.subtitleCalls.at(-1)!.size, "small");
  assertEquals([game.audioCalls.length, game.cueCalls.length], [2, 1]);
  game.store.update({ accessibility: { soundCues: true } });
  assertEquals(game.cueCalls, [false, true]);
  assertEquals(game.subtitleCalls.length, 2);
});

Deno.test("reset('audio') restores the default volumes and mono and applies them", () => {
  using game = attachedWithAudio({
    audio: { volumes: DEFAULT_SETTINGS.audio.volumes, mono: true },
  });
  game.store.update({ audio: { volumes: { sfx: 0 } } });
  game.store.reset("audio");
  assertEquals(game.store.value.audio, DEFAULT_SETTINGS.audio);
  assertEquals(game.audioCalls.at(-1), {
    volumes: { ...DEFAULT_SETTINGS.audio.volumes },
    mono: false,
  });
});

Deno.test("a failing audio target: TAE9020, the defaults applied, the store corrected", () => {
  using game = attachedWithAudio(
    { audio: { volumes: DEFAULT_SETTINGS.audio.volumes, mono: true } },
    true,
  );
  assertEquals(game.codes(), ["TAE9020"]);
  assertEquals(game.audioCalls, [{ volumes: { ...DEFAULT_SETTINGS.audio.volumes }, mono: false }]);
  assertEquals(game.store.value.audio.mono, false);
});

Deno.test("without audio and caption targets the fields apply nothing and log nothing", () => {
  const logs = captureLogs();
  try {
    const store = createSettingsStore({ storage: recordingStorage(), key: KEY });
    store.attach(fakeTarget().target);
    store.update({ audio: { mono: true }, accessibility: { captions: true } });
    assertEquals(store.value.audio.mono, true);
    assertEquals(logs.records.map((record) => record.code), []);
    store.dispose();
  } finally {
    logs.dispose();
  }
});
