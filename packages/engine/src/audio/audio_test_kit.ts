/**
 * Test support for the engine's audio glue: a Simulation with Plugin "audio" on the fake lifecycle
 * environment and the real `@toyart/audio/runtime` attached (main-thread SFX), unlocked by a
 * gesture; and a recording stand-in for `ui.subtitles` and `ui.soundCues`. Tests only.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation, type Plugin, type Simulation } from "@toyart/core";
import { type AudioResource, createAudioPlugin } from "@toyart/audio";
import * as runtimeModule from "@toyart/audio/runtime";
import {
  createFakeLifecycleEnvironment,
  type FakeAudioContext,
  type FakeLifecycleEnvironment,
} from "@toyart/audio/testing";
import type { SoundCue, SubtitleLine, SubtitleOptions } from "@toyart/ui";
import type { CaptionUi } from "./audio_ui_glue.ts";

/** A running audio Game. */
export interface RunningAudio {
  readonly simulation: Simulation;
  readonly audio: AudioResource;
  readonly environment: FakeLifecycleEnvironment;
  readonly context: FakeAudioContext;
}

/** Plugin "audio" (plus `plugins` first) with the runtime attached and audio unlocked. */
export function runningAudio(plugins: readonly Plugin[] = []): RunningAudio {
  const environment = createFakeLifecycleEnvironment();
  const simulation = createSimulation({
    plugins: [...plugins, createAudioPlugin({ environment, synthWorklet: false })],
  });
  const audio = simulation.world.resource("audio");
  audio.attach(runtimeModule);
  environment.gesture();
  assertEquals(audio.state, "running");
  return { simulation, audio, environment, context: environment.contexts[0] };
}

/** Steps `frames` Frames, letting promises settle after each one. */
export async function stepFrames(simulation: Simulation, frames: number): Promise<void> {
  for (let i = 0; i < frames; i++) {
    simulation.step(1);
    await new Promise((done) => setTimeout(done, 0));
  }
}

/** Calls the caption widgets received, in order. */
export interface CaptionUiCalls {
  readonly calls: string[];
  readonly lines: SubtitleLine[];
  readonly cues: SoundCue[];
  readonly options: Partial<SubtitleOptions>[];
  readonly updates: { id: number; yaw: number }[];
}

/** A recording `ui.subtitles` / `ui.soundCues` pair. */
export function recordingCaptionUi(): { ui: CaptionUi; record: CaptionUiCalls } {
  const record: CaptionUiCalls = { calls: [], lines: [], cues: [], options: [], updates: [] };
  const ui = {
    subtitles: {
      show(line: SubtitleLine) {
        record.calls.push(`subtitles.show ${line.id}`);
        record.lines.push(line);
      },
      end(id: number) {
        record.calls.push(`subtitles.end ${id}`);
      },
      configure(options: Partial<SubtitleOptions>) {
        record.calls.push("subtitles.configure");
        record.options.push(options);
      },
      visibleLines: 0,
    },
    soundCues: {
      show(cue: SoundCue) {
        record.calls.push(`soundCues.show ${cue.id}`);
        record.cues.push(cue);
      },
      update(id: number, yaw: number) {
        record.updates.push({ id, yaw });
      },
      end(id: number) {
        record.calls.push(`soundCues.end ${id}`);
      },
      setEnabled(enabled: boolean) {
        record.calls.push(`soundCues.setEnabled ${enabled}`);
      },
    },
  } as CaptionUi;
  return { ui, record };
}
