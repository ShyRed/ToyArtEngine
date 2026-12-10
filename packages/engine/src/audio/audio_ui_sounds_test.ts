/**
 * UI sounds glue (UI-24, M22 contract §15.3): each `ui.sounds` event plays its `feel.ui*` role on
 * the `ui` Bus, nothing plays before the runtime exists or when audio is unavailable, `move` plays
 * at most once per 60 ms of real time, and the unsubscribe stops it.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { PlayOptions } from "@toyart/audio";
import type { UiSoundEvent, UiSounds } from "@toyart/ui";
import { installUiSounds, UI_MOVE_SOUND_INTERVAL_S, type UiSoundAudio } from "./audio_ui_sounds.ts";

/** A fake `ui.sounds` with an `emit` for the test. */
function fakeUi() {
  const listeners: ((event: UiSoundEvent) => void)[] = [];
  const sounds: UiSounds = {
    on(listener) {
      listeners.push(listener);
      return () => listeners.splice(listeners.indexOf(listener), 1);
    },
  };
  return {
    sounds,
    emit: (event: UiSoundEvent) => listeners.forEach((listener) => listener(event)),
  };
}

/** A fake `audio` Resource that records plays. */
function fakeAudio(started: boolean, available = true) {
  const plays: { sound: string; options: PlayOptions | undefined }[] = [];
  const audio: UiSoundAudio & { runtime: unknown } = {
    available,
    runtime: started ? {} : null,
    play(sound, options) {
      plays.push({ sound, options });
      return 1;
    },
  };
  return { audio, plays };
}

Deno.test("every UI sound event plays its feel role on the ui Bus", () => {
  const ui = fakeUi();
  const { audio, plays } = fakeAudio(true);
  installUiSounds(ui, audio, () => 0);
  for (const event of ["move", "confirm", "back", "open", "close"] as const) ui.emit(event);
  assertEquals(plays.map((play) => play.sound), [
    "feel.uiMove",
    "feel.uiConfirm",
    "feel.uiBack",
    "feel.uiOpen",
    "feel.uiClose",
  ]);
  for (const play of plays) assertEquals(play.options, { bus: "ui", spatial: false });
});

Deno.test("nothing plays before the runtime exists or when audio is unavailable", () => {
  const ui = fakeUi();
  const locked = fakeAudio(false);
  installUiSounds(ui, locked.audio, () => 0);
  ui.emit("confirm");
  assertEquals(locked.plays.length, 0, "no queued sound before the first gesture");
  locked.audio.runtime = {};
  ui.emit("confirm");
  assertEquals(locked.plays.length, 1, "plays once audio started");
  const headless = fakeAudio(true, false);
  installUiSounds(fakeUi(), headless.audio, () => 0);
  assertEquals(headless.plays.length, 0);
});

Deno.test("move sounds are rate-limited to one per 60 ms; other events are not", () => {
  const ui = fakeUi();
  const { audio, plays } = fakeAudio(true);
  let now = 10;
  const remove = installUiSounds(ui, audio, () => now);
  ui.emit("move");
  now += 0.03;
  ui.emit("move");
  ui.emit("confirm");
  ui.emit("confirm");
  now += UI_MOVE_SOUND_INTERVAL_S;
  ui.emit("move");
  assertEquals(plays.map((play) => play.sound), [
    "feel.uiMove",
    "feel.uiConfirm",
    "feel.uiConfirm",
    "feel.uiMove",
  ]);
  remove();
  now += 1;
  ui.emit("move");
  assertEquals(plays.length, 4, "unsubscribed");
});
