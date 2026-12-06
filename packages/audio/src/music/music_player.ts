/**
 * The music player (AUD-05, M14 contract §8): `audio` Asset tracks on two reserved channels (A/B)
 * outside the voice pool, loop points from `import.audio`, starts synced to the next beat or bar,
 * equal-power crossfades from two preallocated curves. Requests before the unlock wait for it.
 *
 * @module
 */

import { CROSSFADE_CURVE_POINTS, DEFAULT_BEATS_PER_BAR, MUSIC_FADE_S } from "../audio_constants.ts";
import type { MusicPlayOptions } from "../audio_api.ts";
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

/** Fade that frees a still-audible channel for reuse without a click (s, TUNED). */
const RELEASE_S = 0.05;
/** Gap between a release ramp's end and the next fade-in on the same param (s). */
const RELEASE_GAP_S = 0.005;

/** One reserved music channel: `source → fade → volume → music bus`. */
interface MusicChannel {
  readonly fade: GainNode;
  readonly volume: GainNode;
  /** The source still heard or scheduled; null once it ended, was released or silenced. */
  source: AudioBufferSourceNode | null;
  track: SoundRef | null;
  startedAt: number;
  /** When the scheduled fade-out begins; Infinity while none is scheduled. */
  fadeOutAt: number;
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

/**
 * The track ↔ score handover (M15 contract §9.3): the runtime's music object answers where a
 * synced track starts when no track plays (the score's clock) and hears when a track starts.
 */
export interface TrackHandover {
  /** Start time of a synced track when the player has no track of its own; null = now. */
  boundary(sync: "beat" | "bar", nowS: number): number | null;
  /**
   * A track starts at `startS` with a crossfade of `fadeS`; `bpm` (0 = none), `beatsPerBar` and
   * `offsetS` (into the file) describe its Music Clock.
   */
  trackStarted(
    startS: number,
    fadeS: number,
    bpm: number,
    beatsPerBar: number,
    offsetS: number,
  ): void;
}

/** Plays music tracks on the music Bus. */
export class MusicPlayer {
  readonly #context: BaseAudioContext;
  readonly #resolver: SoundResolver;
  readonly #channels: readonly [MusicChannel, MusicChannel];
  #current = -1;
  #pending: MusicRequest | null = null;
  #running = false;
  #handover: TrackHandover | null = null;

  /** `musicInput` is the music Bus input (in M15, the track source gain on it). */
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
        fadeOutAt: Infinity,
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

  /**
   * Fades the music out from now (default 1.5 s) and forgets a waiting request. A track scheduled
   * for a later beat or bar that has not started is dropped at once; a track whose synced
   * fade-out has not begun yet fades from now too.
   */
  stop(options: { readonly fadeS?: number } = {}): void {
    this.#pending = null;
    this.#current = -1;
    const now = this.#context.currentTime;
    const fadeS = fadeSeconds(options.fadeS);
    for (const channel of this.#channels) {
      if (channel.source === null) continue;
      if (channel.startedAt > now) this.#silence(channel, now);
      else if (channel.fadeOutAt > now) this.#fadeOut(channel, now, fadeS);
    }
  }

  /** Connects the runtime's music object (M15 §9.3). */
  setHandover(handover: TrackHandover): void {
    this.#handover = handover;
  }

  /**
   * Hands over to a score starting at `atS`: forgets a waiting request and fades the current track
   * out from `atS` over `fadeS` (a track scheduled to start at or after `atS` is dropped at once).
   */
  fadeOutAt(atS: number, fadeS: number): void {
    this.#pending = null;
    const now = this.#context.currentTime;
    for (const channel of this.#channels) {
      if (channel.source === null || channel.fadeOutAt <= atS) continue;
      if (channel.startedAt >= atS && channel.startedAt > now) this.#silence(channel, now);
      else this.#fadeOut(channel, atS, fadeS);
    }
    this.#current = -1;
  }

  /** `true` starts a request that waited for the unlock. */
  setRunning(running: boolean): void {
    this.#running = running;
    const pending = this.#pending;
    if (running && pending !== null && pending.buffer !== null) {
      this.#begin(pending, pending.buffer);
    }
  }

  /** Stops both channels and disconnects them; a buffer that arrives later is ignored. */
  dispose(): void {
    this.#pending = null;
    this.#running = false;
    this.#current = -1;
    for (const channel of this.#channels) {
      if (channel.source !== null) channel.source.onended = null;
      try {
        channel.source?.stop();
      } catch { /* not started */ }
      channel.source?.disconnect();
      channel.source = null;
      channel.track = null;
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
    this.#dropScheduled(now);
    const old = this.#channels[this.#current];
    const sync = options.sync ?? "bar";
    let start = old !== undefined && sync !== "now" && old.bpm > 0
      ? nextBoundary(old.startedAt, now, old.bpm, old.beatsPerBar, sync, old.loop, old.offsetS)
      : now;
    if (old === undefined && sync !== "now") start = this.#handover?.boundary(sync, now) ?? now;
    const next = this.#current === 0 ? 1 : 0;
    const channel = this.#channels[next];
    const fade = channel.fade.gain;
    if (channel.source !== null) {
      // Still audible (a fade-out under way): a short fade from its current level frees it.
      this.#release(channel, now);
      start = Math.max(start, now + RELEASE_S + RELEASE_GAP_S);
    } else cancelFrom(fade, now);
    const loop = options.loop ?? true;
    const points = musicLoopPoints(settings, buffer.duration);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.loopStart = points.startS;
    source.loopEnd = points.endS;
    source.connect(channel.fade);
    const fadeS = fadeSeconds(options.fadeS);
    channel.volume.gain.value = dbToGain((settings.volumeDb ?? 0) + (options.volumeDb ?? 0));
    if (fadeS > 0) fade.setValueCurveAtTime(FADE_IN_CURVE, start, fadeS);
    else fade.setValueAtTime(1, start);
    const offsetS = Math.max(0, options.startS ?? 0);
    source.start(start, offsetS);
    Object.assign(channel, {
      source,
      track: request.track,
      startedAt: start,
      fadeOutAt: Infinity,
      offsetS,
      loop: loop ? points : null,
      bpm: settings.bpm ?? 0,
      beatsPerBar: settings.beatsPerBar ?? DEFAULT_BEATS_PER_BAR,
    });
    // A track with `loop: false` ends on its own: the player then has no current track.
    source.onended = () => {
      if (channel.source !== source) return;
      channel.source = null;
      channel.track = null;
      if (this.#channels[this.#current] === channel) this.#current = -1;
    };
    if (old !== undefined) this.#fadeOut(old, start, fadeS);
    this.#current = next;
    this.#handover?.trackStarted(start, fadeS, channel.bpm, channel.beatsPerBar, offsetS);
  }

  /**
   * A current track scheduled for a later beat or bar that has not started yet was never heard:
   * it is dropped at once and the track still heard (if any) becomes the current one again.
   */
  #dropScheduled(now: number): void {
    const scheduled = this.#channels[this.#current];
    if (scheduled === undefined || scheduled.startedAt <= now) return;
    this.#silence(scheduled, now);
    const other = this.#current === 0 ? 1 : 0;
    this.#current = this.#channels[other].source !== null ? other : -1;
  }

  /**
   * Equal-power fade-out from `at` over `fadeS`, from the level the channel has now (so a track
   * still fading in never jumps up); the source stops after it.
   */
  #fadeOut(channel: MusicChannel, at: number, fadeS: number): void {
    const source = channel.source;
    if (source === null) return;
    const now = this.#context.currentTime;
    const from = Math.max(at, now);
    const fade = channel.fade.gain;
    const level = fade.value;
    cancelFrom(fade, now);
    if (fadeS > 0) fade.setValueCurveAtTime(scaledFadeOut(level), from, fadeS);
    else fade.setValueAtTime(0, from);
    source.stop(from + fadeS);
    channel.track = null;
    channel.fadeOutAt = from;
  }

  /** Frees a still-audible channel: a short linear fade from its current level, then stop. */
  #release(channel: MusicChannel, now: number): void {
    const source = channel.source!;
    const fade = channel.fade.gain;
    const level = fade.value;
    cancelFrom(fade, now);
    fade.setValueAtTime(level, now);
    fade.linearRampToValueAtTime(0, now + RELEASE_S);
    source.onended = () => source.disconnect();
    source.stop(now + RELEASE_S);
    channel.source = null;
    channel.track = null;
  }

  /** Stops a channel at once; only for a source that was never heard. */
  #silence(channel: MusicChannel, now: number): void {
    const source = channel.source;
    if (source === null) return;
    source.onended = null;
    try {
      source.stop(now);
    } catch { /* not started */ }
    source.disconnect();
    channel.source = null;
    channel.track = null;
    cancelFrom(channel.fade.gain, now);
  }
}

/** A fade length in seconds: non-negative, finite, default {@link MUSIC_FADE_S}. */
export function fadeSeconds(fadeS: number | undefined): number {
  if (fadeS === undefined || Number.isNaN(fadeS)) return MUSIC_FADE_S;
  return Number.isFinite(fadeS) ? Math.max(0, fadeS) : MUSIC_FADE_S;
}

/** Removes automation from `now` on, cutting a curve or ramp that spans it where supported. */
function cancelFrom(param: AudioParam, now: number): void {
  if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(now);
  else param.cancelScheduledValues(now);
}

/** The equal-power fade-out starting at `level` (the shared curve when the level is 1). */
function scaledFadeOut(level: number): Float32Array {
  if (!(level < 0.999)) return FADE_OUT_CURVE;
  const start = Math.max(0, level);
  return FADE_OUT_CURVE.map((value) => value * start);
}
