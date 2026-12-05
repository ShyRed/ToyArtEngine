/**
 * Audio engine wiring (M14 contract §16): what one Game's engine Plugin does for audio.
 *
 * - `install` (Plugin setup): registers the `audio` Asset loader (every Game, headless included,
 *   so Levels that name audio Assets load anywhere) and routes caption cues to the ui widgets.
 * - `startRuntime` (Plugin load): starts `import()` of the lazy audio entry without awaiting it,
 *   only when audio is available (never headless), and attaches it to the `audio` Resource.
 * - `systems`: `engine.audioImpacts` (postTick, every Game) forwards `contactImpact` events and
 *   warns TAE9028; browser Games add `engine.audioListener` (preRender after `render.camera`,
 *   before the audio Systems: Audio Feel, Quality, Listener pose) and `engine.audioCues` (after
 *   the audio Systems: Sound Cue Indicator yaws).
 * - `settingsTargets`: the settings applier's `audio` (Bus volumes, mono) and `captions`
 *   (subtitles, Sound Cue Indicators) targets.
 *
 * Every per-Frame step no-ops while audio is unavailable; the pose and impacts wait for the
 * runtime. Eager: nothing here imports runtime code.
 *
 * @module
 */

import {
  type AnySystemDefinition,
  defineSystem,
  getLogger,
  isToyArtError,
  type World,
} from "@toyart/core";
import {
  AUDIO_SYSTEM_LABEL,
  type AudioResource,
  type AudioRuntimeFactory,
  createAudioLoader,
} from "@toyart/audio";
import type { QualityLevel } from "@toyart/render";
import "@toyart/physics"; // the contactImpact event type
import type { AudioSettingsTargets } from "../settings/apply_audio_settings.ts";
import { ImpactGlue } from "./audio_impact_glue.ts";
import { loadAudioLazy } from "./audio_lazy_types.ts";
import { ListenerGlue, type ListenerView } from "./audio_listener_glue.ts";
import { FeelGlue, QualityGlue } from "./audio_quality_glue.ts";
import { CaptionRouter } from "./audio_ui_glue.ts";
import { ImpactWarnings } from "./impact_warnings.ts";

/** The renderer surface the audio glue reads (browser Games). */
export interface AudioRendererView extends ListenerView {
  readonly quality: QualityLevel;
}

const log = getLogger("engine");

/** The audio wiring of one Game. */
export class AudioGlue {
  readonly #browser: boolean;
  #renderer: AudioRendererView | null = null;
  readonly #listener = new ListenerGlue();
  readonly #quality = new QualityGlue();
  readonly #feel = new FeelGlue();
  readonly #impacts = new ImpactGlue();
  readonly #warnings = new ImpactWarnings(log);
  #world: World | null = null;
  #audioResource: AudioResource | null = null;
  /** Routes caption cues to `ui.subtitles` and `ui.soundCues` (also the `captions` settings target). */
  readonly captions = new CaptionRouter();

  constructor(kind: "browser" | "headless") {
    this.#browser = kind === "browser";
  }

  /** The browser Game's renderer (Quality, the camera's view for `cameraPlane`). */
  setRenderer(renderer: AudioRendererView | undefined): void {
    this.#renderer = renderer ?? null;
  }

  /** The glue Systems of this Game (see the module doc). */
  systems(): Record<string, AnySystemDefinition> {
    const audioImpacts = defineSystem({
      phase: "postTick",
      doc:
        "Forwards physics contactImpact events to the audio runtime for impactSound Entities and warns TAE9028 for impactSound colliders without impact events.",
      after: ["physicsWriteback"],
      reads: ["contactImpact"],
      run: (world, ctx) => {
        const audio = this.#audio(world);
        if (audio === null || !audio.available) return;
        this.#warnings.check(world);
        if (audio.runtime === null) return;
        this.#impacts.forward(world, ctx.events.read("contactImpact"), audio);
      },
    });
    if (!this.#browser) return { audioImpacts };
    const audioListener = defineSystem({
      phase: "preRender",
      doc:
        "Hands the audio runtime the resolved Audio Feel (on style changes), the renderer's Quality (on changes) and this Frame's Listener pose (audioListener, else the camera target).",
      after: ["render.camera"],
      before: [AUDIO_SYSTEM_LABEL],
      run: (world) => this.#frame(world),
    });
    const audioCues = defineSystem({
      phase: "preRender",
      doc: "Turns the Sound Cue Indicators toward their spatial voices.",
      after: [AUDIO_SYSTEM_LABEL],
      run: (world) => {
        const runtime = this.#audio(world)?.runtime ?? null;
        if (runtime !== null && this.captions.trackedCues > 0) this.captions.updateYaws(runtime);
      },
    });
    return { audioImpacts, audioListener, audioCues };
  }

  /** Plugin setup: the `audio` Asset loader and the caption route; returns the disposer. */
  install(world: World): () => void {
    registerAudioLoader(world);
    const audio = this.#audio(world);
    if (audio === null) return () => {};
    this.captions.attach(world.resource("ui"));
    return audio.onCaption((cue) => this.captions.handle(cue));
  }

  /**
   * Plugin load: starts loading the lazy audio entry (not awaited) when audio is available. When
   * the import rejects (a stale hashed chunk after a deploy, offline), audio becomes unavailable
   * so `ready` and pending `preload()` calls settle instead of waiting forever.
   */
  startRuntime(world: World, load: () => Promise<AudioRuntimeFactory> = loadAudioLazy): void {
    const audio = this.#audio(world);
    if (audio === null || !audio.available) return;
    load().then(
      (module) => audio.attach(module),
      (error) => {
        log.warn(isToyArtError(error) ? error : `audio runtime failed to load: ${error}`);
        const message = error instanceof Error ? error.message : String(error);
        audio.fail(`the audio runtime failed to load (${message})`);
      },
    );
  }

  /** The settings applier's audio targets; none when audio is unavailable. */
  settingsTargets(world: World): AudioSettingsTargets {
    const audio = this.#audio(world);
    return audio?.available === true ? { audio, captions: this.captions } : {};
  }

  /** The World's `audio` Resource, or null in a Game assembled without the audio Plugin. */
  #audio(world: World): AudioResource | null {
    if (this.#world !== world) {
      this.#world = world;
      this.#audioResource = hasResource(world, "audio") ? world.resource("audio") : null;
    }
    return this.#audioResource;
  }

  #frame(world: World): void {
    const audio = this.#audio(world);
    if (audio === null || !audio.available) return;
    this.#feel.update(world.resource("style"), audio);
    if (this.#renderer !== null) this.#quality.update(this.#renderer.quality, audio);
    if (audio.runtime === null) return;
    audio.setListenerPose(this.#listener.update(world, this.#feel.mode, this.#renderer));
  }
}

/** Registers the `audio` Asset loader on the World's registry (once; a Game's own loader wins). */
export function registerAudioLoader(world: World): void {
  if (!hasResource(world, "assets")) return;
  try {
    world.resource("assets").registerLoader(createAudioLoader());
  } catch (error) {
    // TAE7006: a Game Plugin registered its own `audio` loader first; keep it.
    if (!isToyArtError(error) || error.code !== "TAE7006") throw error;
  }
}

/** True when the World registered the Resource `name`. */
function hasResource(world: World, name: string): boolean {
  return world.registry.resources().some((resource) => resource.name === name);
}
