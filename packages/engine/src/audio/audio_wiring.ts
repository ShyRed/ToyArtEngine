/**
 * Audio engine wiring (M14 contract §16): what one Game's engine Plugin does for audio.
 *
 * - `install` (Plugin setup): registers the `audio` Asset loader (every Game, headless included,
 *   so Levels that name audio Assets load anywhere), routes caption cues to the ui widgets and
 *   plays the `ui.sounds` events (`audio_ui_sounds.ts`).
 * - `startRuntime` (Plugin load): starts `import()` of the lazy audio entry without awaiting it,
 *   only when audio is available (never headless), and attaches it to the `audio` Resource.
 * - `systems`: `engine.audioImpacts` (postTick, every Game) forwards `contactImpact` events and
 *   warns TAE9028; browser Games add `engine.audioListener` (preRender after `render.camera`,
 *   before the audio Systems: Audio Feel, Quality, Listener pose) and `engine.audioCues` (after
 *   the audio Systems: Sound Cue Indicator yaws).
 * - `settingsTargets`: the settings applier's `audio` (Bus volumes, mono) and `captions`
 *   (subtitles, Sound Cue Indicators) targets.
 *
 * Every per-Frame step no-ops while audio is unavailable; the pose, impacts and caption cues wait
 * for the runtime. Eager: nothing here imports runtime code. The glue that only runs once the
 * runtime exists (`ListenerGlue`, `ImpactGlue`, `CaptionRouter`) comes from the lazy audio entry,
 * which `startRuntime` loads before it attaches the runtime; the eager part is the Audio Feel and
 * Quality forwarding, the TAE9028 check and the caption settings.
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
  type AudioAssetLoader,
  type AudioResource,
  type AudioRuntimeFactory,
  createAudioLoader,
  createMidiLoader,
} from "@toyart/audio";
import type { QualityLevel } from "@toyart/render";
import "@toyart/physics"; // the contactImpact event type
import type { AudioSettingsTargets } from "../settings/apply_audio_settings.ts";
import type { ImpactGlue } from "./audio_impact_glue.ts";
import { type AudioLazyModule, loadAudioLazy, loadedAudioLazy } from "./audio_lazy_types.ts";
import type { ListenerGlue, ListenerView } from "./audio_listener_glue.ts";
import { FeelGlue, QualityGlue } from "./audio_quality_glue.ts";
import { installUiSounds } from "./audio_ui_sounds.ts";
import type { CaptionRouter } from "./audio_ui_glue.ts";
import { CaptionSettings } from "./caption_settings.ts";
import { ImpactWarnings } from "./impact_warnings.ts";

/** The renderer surface the audio glue reads (browser Games). */
export interface AudioRendererView extends ListenerView {
  readonly quality: QualityLevel;
}

const log = getLogger("engine");

/** The glue that runs once the runtime exists (from the lazy audio entry). */
interface RuntimeGlue {
  readonly listener: ListenerGlue;
  readonly impacts: ImpactGlue;
  readonly captions: CaptionRouter;
}

/** The audio wiring of one Game. */
export class AudioGlue {
  readonly #browser: boolean;
  #renderer: AudioRendererView | null = null;
  readonly #quality = new QualityGlue();
  /** The engine's `audio` Asset loader (null: a Game registered its own); told the Quality. */
  #audioLoader: AudioAssetLoader | null = null;
  readonly #feel = new FeelGlue();
  readonly #warnings = new ImpactWarnings(log);
  #runtimeGlue: RuntimeGlue | null = null;
  #lazyRequested = false;
  #world: World | null = null;
  #audioResource: AudioResource | null = null;
  /** The `captions` settings target; the caption cue router reads it once the runtime exists. */
  readonly captions = new CaptionSettings();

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
        this.#glue()?.impacts.forward(world, ctx.events.read("contactImpact"), audio);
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
        if (runtime === null) return;
        const captions = this.#glue()?.captions;
        if (captions !== undefined && captions.trackedCues > 0) captions.updateYaws(runtime);
      },
    });
    return { audioImpacts, audioListener, audioCues };
  }

  /**
   * Plugin setup: the `audio` and `midi` Asset loaders, the caption route and the UI sounds
   * (`audio_ui_sounds.ts`, M22 §15.3); returns the disposer.
   */
  install(world: World): () => void {
    this.#audioLoader = registerAudioLoaders(world);
    const audio = this.#audio(world);
    if (audio === null) return () => {};
    const ui = world.resource("ui");
    this.captions.attach(ui);
    const removeUiSounds = installUiSounds(ui, audio);
    const removeCaptions = audio.onCaption((cue) => this.#glue()?.captions.handle(cue));
    return () => {
      removeCaptions();
      removeUiSounds();
    };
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
      (module) => {
        // The runtime glue first (the lazy entry is loaded by now), so the runtime's first caption
        // cue and Frame find it.
        this.#glue();
        audio.attach(module);
      },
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
    if (this.#renderer !== null) {
      this.#quality.update(this.#renderer.quality, audio, this.#audioLoader);
    }
    if (audio.runtime === null) return;
    const listener = this.#glue()?.listener;
    if (listener === undefined) return;
    audio.setListenerPose(listener.update(world, this.#feel.mode, this.#renderer));
  }

  /**
   * The runtime glue, or null until the lazy audio entry has loaded. `startRuntime` creates it
   * before the runtime exists; a runtime attached another way (a Game's own `attach`, tests)
   * starts loading the entry here and waits for it.
   */
  #glue(): RuntimeGlue | null {
    if (this.#runtimeGlue !== null) return this.#runtimeGlue;
    const module = loadedAudioLazy();
    if (module !== null) return this.#createRuntimeGlue(module);
    if (!this.#lazyRequested) {
      this.#lazyRequested = true;
      loadAudioLazy().catch((error) => log.warn(`audio glue failed to load: ${error}`));
    }
    return null;
  }

  #createRuntimeGlue(module: AudioLazyModule): RuntimeGlue {
    this.#runtimeGlue ??= {
      listener: new module.ListenerGlue(),
      impacts: new module.ImpactGlue(),
      captions: new module.CaptionRouter(this.captions),
    };
    return this.#runtimeGlue;
  }
}

/**
 * Registers the `audio` and `midi` (M15 §8.2) Asset loaders on the World's registry (each once; a
 * Game's own loader of the type wins). Returns the engine's `audio` loader when it was registered
 * (the Quality glue tells it the Quality, M18 §11), else null.
 */
export function registerAudioLoaders(world: World): AudioAssetLoader | null {
  if (!hasResource(world, "assets")) return null;
  const assets = world.resource("assets");
  const audioLoader = createAudioLoader();
  let registered: AudioAssetLoader | null = null;
  for (const loader of [audioLoader, createMidiLoader()]) {
    try {
      assets.registerLoader(loader);
      if (loader === audioLoader) registered = audioLoader;
    } catch (error) {
      // TAE7006: a Game Plugin registered its own loader of this type first; keep it.
      if (!isToyArtError(error) || error.code !== "TAE7006") throw error;
    }
  }
  return registered;
}

/** True when the World registered the Resource `name`. */
function hasResource(world: World, name: string): boolean {
  return world.registry.resources().some((resource) => resource.name === name);
}
