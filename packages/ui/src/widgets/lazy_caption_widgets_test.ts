/**
 * The lazy caption widget facades (M14 contract §2.3): `configure` and `setEnabled` never load a
 * widget, the first `show` does, calls made while loading replay in order with the latest options,
 * a failed load is logged and dropped, and a disposed part never creates its widget.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import type { UiPartDeps } from "../ui_runtime_types.ts";
import type { SoundCuesWidget, SubtitleOptions, SubtitlesWidget } from "./caption_widget_types.ts";
import {
  type CaptionWidgetLoaders,
  type CaptionWidgetPart,
  createCaptionWidgets,
  DEFAULT_SUBTITLE_OPTIONS,
} from "./lazy_caption_widgets.ts";

/** Loaders that record what the widgets receive and resolve when `release` is called. */
function recordingLoaders() {
  const calls: string[] = [];
  let created: { options?: SubtitleOptions; enabled?: boolean } = {};
  let releaseLoad!: () => void;
  const gate = new Promise<void>((resolve) => (releaseLoad = resolve));
  const loads: string[] = [];
  const subtitlesPart = (_deps: UiPartDeps, options: SubtitleOptions) => {
    created = { ...created, options };
    const widget: SubtitlesWidget = {
      show: (line) => void calls.push(`show ${line.id}`),
      end: (id) => void calls.push(`end ${id}`),
      configure: (change) => void calls.push(`configure ${JSON.stringify(change)}`),
      visibleLines: 0,
    };
    return { widget } as CaptionWidgetPart<SubtitlesWidget>;
  };
  const cuesPart = (_deps: UiPartDeps, enabled: boolean) => {
    created = { ...created, enabled };
    const widget: SoundCuesWidget = {
      show: (cue) => void calls.push(`cue ${cue.id}`),
      update: (id, yaw) => void calls.push(`update ${id} ${yaw}`),
      end: (id) => void calls.push(`cueEnd ${id}`),
      setEnabled: (on) => void calls.push(`enabled ${on}`),
    };
    return { widget } as CaptionWidgetPart<SoundCuesWidget>;
  };
  const loaders: CaptionWidgetLoaders = {
    subtitles: () => (loads.push("subtitles"), gate.then(() => subtitlesPart)),
    soundCues: () => (loads.push("soundCues"), gate.then(() => cuesPart)),
  };
  return { loaders, calls, loads, release: releaseLoad, created: () => created };
}

const deps = {} as UiPartDeps;

Deno.test("configure and setEnabled store values without loading anything", async () => {
  const fake = recordingLoaders();
  const part = createCaptionWidgets(deps, fake.loaders);
  part.subtitles.configure({ size: "large" });
  part.subtitles.end(4);
  part.soundCues.setEnabled(false);
  part.soundCues.update(1, 0);
  fake.release();
  await part.whenLoaded();
  assertEquals(fake.loads, []);
  assertEquals(part.subtitles.visibleLines, 0);
});

Deno.test("the first show loads; calls while loading replay in order with the latest options", async () => {
  const fake = recordingLoaders();
  const part = createCaptionWidgets(deps, fake.loaders);
  part.subtitles.show({ id: 1, kind: "speech", text: "a", durationS: 1 });
  part.subtitles.configure({ background: 0.2 });
  part.subtitles.end(1);
  part.subtitles.show({ id: 2, kind: "speech", text: "b", durationS: 1 });
  part.soundCues.show({ id: 5, yaw: 1, durationS: 1 });
  part.soundCues.update(5, 2);
  assertEquals(fake.loads, ["subtitles", "soundCues"]);
  fake.release();
  await part.whenLoaded();
  assertEquals(fake.created().options, { ...DEFAULT_SUBTITLE_OPTIONS, background: 0.2 });
  assertEquals(fake.created().enabled, true);
  assertEquals(fake.calls, ["show 1", "end 1", "show 2", "cue 5", "update 5 2"]);
  part.subtitles.configure({ size: "small" });
  assertEquals(fake.calls.at(-1), 'configure {"size":"small"}', "loaded: forwarded");
});

Deno.test("lines of a switched-off kind neither load nor queue", async () => {
  const fake = recordingLoaders();
  const part = createCaptionWidgets(deps, fake.loaders);
  part.subtitles.show({ id: 1, kind: "sound", text: "a", durationS: 1 });
  part.subtitles.configure({ speech: false });
  part.subtitles.show({ id: 2, kind: "speech", text: "b", durationS: 1 });
  fake.release();
  await part.whenLoaded();
  assertEquals(fake.loads, []);
});

Deno.test("a failed load is logged once and drops the waiting calls", async () => {
  const capture = captureLogs();
  try {
    const part = createCaptionWidgets(deps, {
      subtitles: () => Promise.reject(new Error("offline")),
      soundCues: () => Promise.reject(new Error("offline")),
    });
    part.subtitles.show({ id: 1, kind: "speech", text: "a", durationS: 1 });
    await part.whenLoaded();
    const warnings = capture.records.filter((record) => record.message.includes("offline"));
    assertEquals(warnings.length, 1);
    assertEquals(part.subtitles.visibleLines, 0);
  } finally {
    capture.dispose();
  }
});

Deno.test("after a failed load, updates and ends are dropped and the next show retries", async () => {
  const capture = captureLogs();
  try {
    const fake = recordingLoaders();
    let attempts = 0;
    const part = createCaptionWidgets(deps, {
      subtitles: fake.loaders.subtitles,
      soundCues: () =>
        ++attempts === 1 ? Promise.reject(new Error("offline")) : fake.loaders.soundCues(),
    });
    part.soundCues.show({ id: 5, yaw: 1, durationS: Infinity });
    await part.whenLoaded();
    for (let frame = 0; frame < 120; frame++) part.soundCues.update(5, frame);
    part.soundCues.end(5);
    assertEquals(fake.loads, [], "updates and ends never load");
    part.soundCues.show({ id: 7, yaw: 0, durationS: 1 });
    part.soundCues.update(7, 0.5);
    assertEquals(attempts, 2, "the next show retries the load");
    fake.release();
    await part.whenLoaded();
    assertEquals(fake.calls, ["cue 7", "update 7 0.5"], "nothing from before the retry replays");
    part.soundCues.show({ id: 8, yaw: 0, durationS: 1 });
    assertEquals(attempts, 2);
    const warnings = capture.records.filter((record) => record.message.includes("offline"));
    assertEquals(warnings.length, 1);
  } finally {
    capture.dispose();
  }
});

Deno.test("a part disposed while loading never creates its widget", async () => {
  const fake = recordingLoaders();
  const part = createCaptionWidgets(deps, fake.loaders);
  part.subtitles.show({ id: 1, kind: "speech", text: "a", durationS: 1 });
  part.dispose?.();
  fake.release();
  await part.whenLoaded();
  assertEquals(fake.created(), {});
  assertEquals(fake.calls, []);
});
