/**
 * The sound resolver (M14 contract §6.1, ADR 0094): turns a Sound Reference into a play request
 * and its buffer. `feel.<role>` resolves through the current Audio Feel; `sfx.<name>` through the
 * sound sources (rendered variants); `audio.<id>` through the Asset registry and the decode cache.
 *
 * @module
 */

import type { Logger, ToyArtError } from "@toyart/core";
import { type AudioClip, audioSettingsOf } from "../assets/audio_clip.ts";
import {
  DEFAULT_SFX_MAX_VOICES,
  DEFAULT_SOUND_MAX_VOICES,
  SFX_VARIANTS,
} from "../audio_constants.ts";
import { audioRuntimeErrors } from "../audio_runtime_errors.ts";
import type { PlayOptions, SoundRef } from "../audio_types.ts";
import { type ParsedSoundRef, parseSoundRef, tryParseSoundRef } from "../sound_ref.ts";
import { playJitter, semitonesToRate } from "../voices/jitter.ts";
import { buildRequest, type BuiltRequest, type SoundDefaults } from "./build_request.ts";
import type { DecodeCache } from "./decode_cache.ts";
import type { AudioClipHandle, AudioClipSource } from "./runtime_handle.ts";
import type { ResolvedAudioFeel, SoundSources } from "./runtime_types.ts";

/** A resolved play and where its buffer comes from. */
export interface ResolvedSound extends BuiltRequest {
  /** The buffer now, or later (null when loading or decoding failed). */
  readonly buffer: AudioBuffer | Promise<AudioBuffer | null>;
}

/** What the resolver reads. */
export interface ResolverDeps {
  readonly log: Logger;
  readonly feel: () => ResolvedAudioFeel;
  readonly sources: () => SoundSources;
  readonly clips: AudioClipSource | null;
  readonly decode: DecodeCache;
  /** Base seed of per-voice jitter. */
  readonly baseSeed: number;
}

/** Resolves Sound References for the runtime. */
export class SoundResolver {
  readonly #deps: ResolverDeps;
  readonly #handles = new Map<string, AudioClipHandle>();
  readonly #warned = new Set<string>();
  #voiceCounter = 0;

  constructor(deps: ResolverDeps) {
    this.#deps = deps;
  }

  /**
   * Resolves `sound` for a play. Throws TAE9802 when it is not a Sound Reference; returns null
   * (logged once) for unknown presets or roles and unknown or failed Assets.
   */
  resolve(sound: SoundRef, options: PlayOptions, site = "game.audio.play"): ResolvedSound | null {
    const parsed = this.#concrete(parseSoundRef(sound, site), sound);
    if (parsed === null) return null;
    const seed = options.seed ?? this.#voiceCounter++;
    if (parsed.kind === "sfx") return this.#resolveSfx(parsed.preset, options, seed);
    return this.#resolveAsset(parsed.id, options, seed);
  }

  /** The clip of an `audio` Asset: now, later, or null (unknown or failed, logged once). */
  clip(id: string): AudioClip | Promise<AudioClip | null> | null {
    const clips = this.#deps.clips;
    if (clips === null) {
      this.#logLoadError(id, new Error(`No Asset registry is attached; ${id} cannot load.`));
      return null;
    }
    let handle = this.#handles.get(id);
    if (handle === undefined) {
      handle = clips.acquire(id);
      this.#handles.set(id, handle);
    }
    if (handle.status === "ready") return handle.value as AudioClip;
    if (handle.status === "loading") {
      return handle.ready.then((value) => value as AudioClip, (error) => {
        this.#logLoadError(id, error);
        return null;
      });
    }
    this.#logLoadError(id, handle.error);
    return null;
  }

  /** The decoded buffer of an `audio` Asset (loads and decodes on demand). */
  assetBuffer(id: string): AudioBuffer | Promise<AudioBuffer | null> | null {
    const clip = this.clip(id);
    if (clip === null) return null;
    if (clip instanceof Promise) {
      return clip.then((loaded) => loaded === null ? null : this.#deps.decode.get(loaded));
    }
    return this.#deps.decode.get(clip);
  }

  /** The `import.audio` settings of an Asset from its manifest entry (empty when unknown). */
  settingsOf(id: string) {
    const entry = this.#deps.clips?.entry?.(id);
    return entry === undefined ? {} : audioSettingsOf(entry);
  }

  /** Loads and decodes Assets, renders every SFX variant, ahead of the first play. */
  async preload(sounds: readonly SoundRef[]): Promise<void> {
    const work: Promise<unknown>[] = [];
    for (const sound of sounds) {
      const parsed = this.#concrete(parseSoundRef(sound, "game.audio.preload"), sound);
      if (parsed?.kind === "asset") work.push(Promise.resolve(this.assetBuffer(parsed.id)));
      else if (parsed?.kind === "sfx" && this.#deps.sources().sfx.get(parsed.preset) !== null) {
        for (let variant = 0; variant < SFX_VARIANTS; variant++) {
          work.push(
            Promise.resolve(this.#deps.sources().sfxBuffer(parsed.preset, variant, undefined)),
          );
        }
      }
    }
    await Promise.all(work);
  }

  /** Releases every Asset handle. */
  dispose(): void {
    for (const handle of this.#handles.values()) handle.release();
    this.#handles.clear();
  }

  /** `feel.<role>` → the role's `sfx.*`/`audio.*` reference; null (logged once) when unusable. */
  #concrete(
    parsed: ParsedSoundRef,
    sound: string,
  ): Exclude<ParsedSoundRef, { kind: "feel" }> | null {
    if (parsed.kind !== "feel") return parsed;
    const roles = this.#deps.feel().sfx.roles;
    const target = tryParseSoundRef(roles[parsed.role] ?? "");
    if (target === null || target.kind === "feel") {
      this.#warnOnce(
        sound,
        () => audioRuntimeErrors.unknownSfx({ ref: sound, candidates: Object.keys(roles) }),
      );
      return null;
    }
    return target;
  }

  #resolveSfx(name: string, options: PlayOptions, seed: number): ResolvedSound | null {
    const sources = this.#deps.sources();
    const preset = sources.sfx.get(name);
    if (preset === null) {
      this.#warnOnce(
        `sfx.${name}`,
        () =>
          audioRuntimeErrors.unknownSfx({
            ref: `sfx.${name}`,
            candidates: [...sources.sfx.names()],
          }),
      );
      return null;
    }
    const defaults: SoundDefaults = {
      key: `sfx.${name}`,
      bus: preset.bus,
      loop: false,
      volumeDb: 0,
      pitchJitter: preset.jitter.pitch,
      volumeJitterDb: preset.jitter.volumeDb,
      maxVoices: preset.maxVoices ?? DEFAULT_SFX_MAX_VOICES,
      priority: preset.priority,
      reverbSendDb: preset.reverbSendDb ?? 0,
      caption: preset.caption,
      feelRate: semitonesToRate(this.#deps.feel().sfx.pitchSemitones),
    };
    const jitter = playJitter(
      this.#deps.baseSeed,
      seed,
      defaults.pitchJitter,
      defaults.volumeJitterDb,
    );
    const built = buildRequest(defaults, options, jitter);
    return { ...built, buffer: sources.sfxBuffer(name, jitter.variant, options.variation) };
  }

  #resolveAsset(id: string, options: PlayOptions, seed: number): ResolvedSound | null {
    const buffer = this.assetBuffer(id);
    if (buffer === null) return null;
    const settings = this.settingsOf(id);
    const defaults: SoundDefaults = {
      key: id,
      bus: settings.bus,
      loop: settings.loop ?? (settings.bus === "music" ? true : undefined),
      volumeDb: settings.volumeDb ?? 0,
      pitchJitter: settings.pitchJitter ?? 0,
      volumeJitterDb: settings.volumeJitterDb ?? 0,
      maxVoices: settings.maxVoices ?? DEFAULT_SOUND_MAX_VOICES,
      priority: settings.priority,
      reverbSendDb: 0,
      caption: settings.caption,
      speaker: settings.speaker,
      captionKind: settings.captionKind,
      feelRate: 1,
    };
    const jitter = playJitter(
      this.#deps.baseSeed,
      seed,
      defaults.pitchJitter,
      defaults.volumeJitterDb,
    );
    return { ...buildRequest(defaults, options, jitter), buffer };
  }

  #logLoadError(id: string, error: unknown): void {
    if (this.#warned.has(id)) return;
    this.#warned.add(id);
    this.#deps.log.error(
      error instanceof Error ? error.message : `Audio Asset ${id} failed to load.`,
      error,
    );
  }

  #warnOnce(key: string, make: () => ToyArtError): void {
    if (this.#warned.has(key)) return;
    this.#warned.add(key);
    this.#deps.log.warn(make());
  }
}
