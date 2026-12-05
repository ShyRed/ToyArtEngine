/**
 * The music player (AUD-05, M14 contract §8): `audio` Asset tracks on two reserved channels (A/B)
 * outside the voice pool, loop points from `import.audio`, starts synced to the next beat or bar,
 * equal-power crossfades from two preallocated curves. Requests before the unlock wait for it.
 *
 * @module
 */

import { CROSSFADE_CURVE_POINTS, DEFAULT_BEATS_PER_BAR, MUSIC_FADE_S } from "../audio_constants.ts";
import type { MusicApi, MusicPlayOptions } from "../audio_api.ts";
import type { AudioImportSettings } from "../assets/audio_clip.ts";
import { audioErrors } from "../audio_errors.ts";
import type { SoundRef } from "../audio_types.ts";
import { dbToGain } from "../mixer/gain_math.ts";
import type { SoundResolver } from "../runtime/sound_resolver.ts";
import { parseSoundRef } from "../sound_ref.ts";
import { type LoopPoints, musicLoopPoints, nextBoundary, trackPosition } from "./music_timing.ts";

/** Equal-power fade-in: sin(t·π/2) over CROSSFADE_CURVE_POINTS points. */
const FADE_IN_CURVE = Float32Array.from(
  { length: CROSSFADE_CURVE_POINTS },
  (_, i) => Math.sin((i / (CROSSFADE_CURVE_POINTS - 1)) * Math.PI / 2),
);
/** Equal-power fade-out: cos(t·π/2). */
const FADE_OUT_CURVE = Float32Array.from(
  { length: CROSSFADE_CURVE_POINTS },
  (_, i) => Math.cos((i / (CROSSFADE_CURVE_POINTS - 1)) * Math.PI / 2),
);

/** One reserved music channel: `source → fade → volume → music bus`. */
interface MusicChannel {
  readonly fade: GainNode;
  readonly volume: GainNode;
  source: AudioBufferSourceNode | null;
  track: SoundRef | null;
  startedAt: number;
  offsetS: number;
  loop: LoopPoints | null;
  bpm: number;
  beatsPerBar: number;
}

/** A play request that waits for its buffer or the unlock. */
interface MusicRequest {
  readonly track: SoundRef;
  readonly id: string;
  readonly options: MusicPlayOptions;
  buffer: AudioBuffer | null;
}

/** Plays music tracks on the music Bus. */
export class MusicPlayer implements MusicApi {
  readonly #context: BaseAudioContext;
  readonly #resolver: SoundResolver;
  readonly #channels: readonly [MusicChannel, MusicChannel];
  #current = -1;
  #pending: MusicRequest | null = null;
  #running = false;

  /** `musicInput` is the music Bus input. */
  constructor(context: BaseAudioContext, musicInput: AudioNode, resolver: SoundResolver) {
    this.#context = context;
    this.#resolver = resolver;
    const channel = (): MusicChannel => {
      const fade = context.createGain();
      const volume = context.createGain();
      fade.connect(volume).connect(musicInput);
      return {
        fade,
        volume,
        source: null,
        track: null,
        startedAt: 0,
        offsetS: 0,
        loop: null,
        bpm: 0,
        beatsPerBar: DEFAULT_BEATS_PER_BAR,
      };
    };
    this.#channels = [channel(), channel()];
  }

  /** The requested or playing track. */
  get track(): SoundRef | null {
    return this.#pending?.track ?? this.#channels[this.#current]?.track ?? null;
  }

  /** True while a track plays. */
  get playing(): boolean {
    return this.#current >= 0;
  }

  /** Seconds into the current track (loops wrap), NaN when none. */
  get positionS(): number {
    const channel = this.#channels[this.#current];
    if (channel === undefined) return NaN;
    return trackPosition(
      this.#context.currentTime - channel.startedAt,
      channel.offsetS,
      channel.loop,
    );
  }

  /** Plays a track; TAE9804 for `sfx.`/`feel.` references; the current track again is a no-op. */
  play(track: SoundRef, options: MusicPlayOptions = {}): void {
    const parsed = parseSoundRef(track, "game.audio.music.play");
    if (parsed.kind !== "asset") throw audioErrors.musicNotAnAsset({ ref: track });
    if (this.track === track) return;
    const request: MusicRequest = { track, id: parsed.id, options, buffer: null };
    this.#pending = request;
    const buffer = this.#resolver.assetBuffer(parsed.id);
    if (buffer === null) {
      this.#pending = null;
      return;
    }
    if (buffer instanceof Promise) {
      buffer.then((ready) => {
        if (this.#pending !== request) return;
        if (ready === null) this.#pending = null;
        else this.#arrived(request, ready);
      });
    } else this.#arrived(request, buffer);
  }

  /** Fades the current track out (default 1.5 s) and forgets a waiting request. */
  stop(options: { readonly fadeS?: number } = {}): void {
    this.#pending = null;
    const channel = this.#channels[this.#current];
    this.#current = -1;
    if (channel === undefined) return;
    this.#fadeOut(channel, this.#context.currentTime, options.fadeS ?? MUSIC_FADE_S);
  }

  /** `true` starts a request that waited for the unlock. */
  setRunning(running: boolean): void {
    this.#running = running;
    const pending = this.#pending;
    if (running && pending !== null && pending.buffer !== null) {
      this.#begin(pending, pending.buffer);
    }
  }

  /** Stops both channels and disconnects them. */
  dispose(): void {
    for (const channel of this.#channels) {
      try {
        channel.source?.stop();
      } catch { /* not started */ }
      channel.source?.disconnect();
      channel.fade.disconnect();
      channel.volume.disconnect();
    }
  }

  #arrived(request: MusicRequest, buffer: AudioBuffer): void {
    request.buffer = buffer;
    if (this.#running) this.#begin(request, buffer);
  }

  #settings(id: string): AudioImportSettings {
    const clip = this.#resolver.clip(id);
    if (clip !== null && !(clip instanceof Promise)) return clip.settings;
    return this.#resolver.settingsOf(id);
  }

  #begin(request: MusicRequest, buffer: AudioBuffer): void {
    this.#pending = null;
    const context = this.#context;
    const now = context.currentTime;
    const options = request.options;
    const settings = this.#settings(request.id);
    const old = this.#channels[this.#current];
    const sync = options.sync ?? "bar";
    const start = old !== undefined && sync !== "now" && old.bpm > 0
      ? nextBoundary(old.startedAt, now, old.bpm, old.beatsPerBar, sync, old.loop, old.offsetS)
      : now;
    const next = this.#current === 0 ? 1 : 0;
    const channel = this.#channels[next];
    this.#silence(channel, now);
    const loop = options.loop ?? true;
    const points = musicLoopPoints(settings, buffer.duration);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.loopStart = points.startS;
    source.loopEnd = points.endS;
    source.connect(channel.fade);
    const fadeS = Math.max(0, options.fadeS ?? MUSIC_FADE_S);
    channel.volume.gain.value = dbToGain((settings.volumeDb ?? 0) + (options.volumeDb ?? 0));
    const fade = channel.fade.gain;
    fade.cancelScheduledValues(now);
    if (fadeS > 0) fade.setValueCurveAtTime(FADE_IN_CURVE, start, fadeS);
    else fade.setValueAtTime(1, start);
    const offsetS = Math.max(0, options.startS ?? 0);
    source.start(start, offsetS);
    Object.assign(channel, {
      source,
      track: request.track,
      startedAt: start,
      offsetS,
      loop: loop ? points : null,
      bpm: settings.bpm ?? 0,
      beatsPerBar: settings.beatsPerBar ?? DEFAULT_BEATS_PER_BAR,
    });
    if (old !== undefined) this.#fadeOut(old, start, fadeS);
    this.#current = next;
  }

  /** Equal-power fade-out from `at` over `fadeS`; the source stops after it. */
  #fadeOut(channel: MusicChannel, at: number, fadeS: number): void {
    const source = channel.source;
    if (source === null) return;
    const now = this.#context.currentTime;
    const fade = channel.fade.gain;
    if (typeof fade.cancelAndHoldAtTime === "function") fade.cancelAndHoldAtTime(now);
    else fade.cancelScheduledValues(now);
    if (fadeS > 0) fade.setValueCurveAtTime(FADE_OUT_CURVE, Math.max(at, now), fadeS);
    else fade.setValueAtTime(0, Math.max(at, now));
    source.stop(Math.max(at, now) + fadeS);
    channel.track = null;
  }

  /** Stops a channel at once (it is about to be reused). */
  #silence(channel: MusicChannel, now: number): void {
    if (channel.source === null) return;
    try {
      channel.source.stop(now);
    } catch { /* not started */ }
    channel.source.disconnect();
    channel.source = null;
  }
}
