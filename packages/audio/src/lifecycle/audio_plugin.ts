/**
 * Plugin "audio" (M14 contract §3, §7.1, §16.1, §16.2; M15 §11.2): the six audio Components, the
 * `audio` Resource (the facade `game.audio`), two delegating Systems that no-op until the runtime
 * is loaded, and the `musicTime` Resource with the `musicBeat` and `musicSection` events and their
 * System `audio.musicTime` (phase `input`). Nothing here imports `@toyart/audio/runtime`: whoever loads it calls
 * `world.resource("audio").attach(runtime)` (see `runtime_handle.ts`).
 *
 * @module
 */

import {
  definePlugin,
  defineResource,
  defineSystem,
  getLogger,
  type Logger,
  type Plugin,
  type World,
} from "@toyart/core";
import { MAX_VOICES_LIMIT } from "../audio_constants.ts";
import type { AudioLifecycleEnvironment, AudioOptions } from "../audio_api.ts";
import { audioErrors } from "../audio_errors.ts";
import { AUDIO_COMPONENTS } from "../components/audio_components.ts";
import { validDuckRules, validSnapshots } from "../mixer/mix_checks.ts";
import type { AudioClipSource } from "../runtime/runtime_handle.ts";
import { AudioFacade, type AudioResource } from "./audio_facade.ts";
import { AudioLifecycle, browserLifecycleEnvironment } from "./audio_lifecycle.ts";
import {
  createMusicTimeSystem,
  MusicBeat,
  MusicSectionChanged,
  MusicTimeResource,
} from "../music/music_time_system.ts";

declare module "@toyart/core" {
  interface ResourceTypes {
    audio: AudioResource;
  }
}

/** Extra Plugin settings the engine passes. */
export interface AudioPluginSettings {
  /** Headless Games are always unavailable. */
  readonly headless?: boolean;
  /** Source of `audio` Assets; default: the World's `assets` Resource when registered. */
  readonly clips?: (world: World) => AudioClipSource | null;
}

/** Ordering label of the audio Systems (the listener glue runs `before: ["audio"]`). */
export const AUDIO_SYSTEM_LABEL = "audio";

/** The `assets` Resource as a clip source, or null when the Game has none. */
function assetsClips(world: World): AudioClipSource | null {
  try {
    const assets = (world.resource as (name: string) => unknown)("assets");
    return assets !== null && typeof assets === "object" && "acquire" in assets
      ? assets as AudioClipSource
      : null;
  } catch {
    return null;
  }
}

/** Checks the options; an invalid value logs TAE9809 and falls back to its default. */
export function resolveAudioOptions(options: AudioOptions, log: Logger): AudioOptions {
  const resolved: { -readonly [K in keyof AudioOptions]: AudioOptions[K] } = { ...options };
  const maxVoices: unknown = options.maxVoices;
  if (
    maxVoices !== undefined &&
    (!Number.isInteger(maxVoices) || (maxVoices as number) < 1 ||
      (maxVoices as number) > MAX_VOICES_LIMIT)
  ) {
    log.warn(audioErrors.invalidAudioOption({
      option: "audio.maxVoices",
      value: String(maxVoices),
      expected: `an integer in 1..${MAX_VOICES_LIMIT}`,
    }));
    delete resolved.maxVoices;
  }
  const synthWorklet: unknown = options.synthWorklet;
  if (synthWorklet !== undefined && typeof synthWorklet !== "boolean") {
    log.warn(audioErrors.invalidAudioOption({
      option: "audio.synthWorklet",
      value: String(synthWorklet),
      expected: "true or false",
    }));
    delete resolved.synthWorklet;
  }
  if (options.ducking !== undefined && !Array.isArray(options.ducking)) {
    log.warn(audioErrors.invalidAudioOption({
      option: "audio.ducking",
      value: String(options.ducking),
      expected: "an array of DuckRule",
    }));
    delete resolved.ducking;
  } else if (options.ducking !== undefined) {
    resolved.ducking = validDuckRules(options.ducking, "audio.ducking", log);
  }
  if (options.snapshots !== undefined) {
    if (options.snapshots === null || typeof options.snapshots !== "object") {
      log.warn(audioErrors.invalidAudioOption({
        option: "audio.snapshots",
        value: String(options.snapshots),
        expected: "an object of MixSnapshot by name",
      }));
      delete resolved.snapshots;
    } else resolved.snapshots = validSnapshots(options.snapshots, "audio.snapshots", log);
  }
  return resolved;
}

/** Why audio is unavailable, or null when it may run. */
function unavailableReason(
  options: AudioOptions | false,
  settings: AudioPluginSettings,
  environment: AudioLifecycleEnvironment | null,
): string | null {
  if (options === false) return "createGame({ audio: false })";
  if (settings.headless === true) return "headless Game";
  if (environment === null || environment.createContext === null) return "no Web Audio here";
  return null;
}

const sources = defineSystem({
  phase: "preRender",
  doc: "Starts, restarts, ramps and stops audioSource voices (no-op until the audio runtime runs).",
  labels: [AUDIO_SYSTEM_LABEL],
  queries: { sources: { with: ["audioSource"] } },
  run(world, ctx) {
    world.resource("audio").runtime?.updateSources(world, ctx.queries.sources);
  },
});

const musicTime = createMusicTimeSystem((world) => world.resource("audio"));

const frame = defineSystem({
  phase: "preRender",
  doc: "Reaps ended voices, moves spatial voices, updates zones and ambience (no-op until loaded).",
  labels: [AUDIO_SYSTEM_LABEL],
  after: ["audio.sources"],
  run(world) {
    world.resource("audio").runtime?.updateFrame(world);
  },
});

/**
 * Plugin "audio". `options` false (or a headless Game, or no `AudioContext`) makes audio
 * unavailable forever: Systems no-op, `play` returns 0, `ready` resolves. Otherwise the lifecycle
 * waits for the first gesture (`setup` installs its listeners).
 */
export function createAudioPlugin(
  options: AudioOptions | false = {},
  settings: AudioPluginSettings = {},
): Plugin {
  const log = getLogger("audio");
  const resolved = options === false ? {} : resolveAudioOptions(options, log);
  const AudioResourceDef = defineResource("audio", {
    doc: "game.audio: plays Sound References, the mixer, music, SFX Presets and captions.",
    create: (world: World): AudioResource => {
      const environment = options === false || settings.headless === true
        ? null
        : resolved.environment ?? browserLifecycleEnvironment();
      const reason = unavailableReason(options, settings, environment);
      const lifecycle = new AudioLifecycle(reason === null ? environment : null);
      return new AudioFacade(lifecycle, resolved, {
        unavailableReason: reason ?? "",
        clips: () => (settings.clips ?? assetsClips)(world),
        work: world.resource("workQueues"),
        log,
      });
    },
  });
  return definePlugin({
    name: "audio",
    doc: "Sound: audio Components, the game.audio facade and the lazy audio runtime's Systems.",
    components: AUDIO_COMPONENTS,
    resources: [AudioResourceDef, MusicTimeResource],
    events: [MusicBeat, MusicSectionChanged],
    systems: { musicTime, sources, frame },
    setup(world) {
      const facade = world.resource("audio") as AudioFacade;
      facade.startLifecycle();
      return () => facade.dispose();
    },
  });
}
