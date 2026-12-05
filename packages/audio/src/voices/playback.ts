/**
 * Voice playback (AUD-03, M14 contract §6): pool grants and stealing, pooled slots, SoundId
 * generations, the late-play window, the before-unlock rules (one-shots refused, loops wait),
 * start with fade-in and delay, stop with fades, reaping and caption cues.
 *
 * @module
 */

import {
  BUS_REVERB_SEND,
  DEFAULT_STOP_FADE_S,
  LATE_PLAY_WINDOW_S,
  MIX_RAMP_S,
  SOUND_ID_SLOTS,
  STEAL_FADE_S,
} from "../audio_constants.ts";
import type { AudioRuntimeStats } from "../runtime/runtime_handle.ts";
import { captionEndCue, captionStartCue } from "../captions/caption_cues.ts";
import type { CaptionCue, PlayBusName, SoundId } from "../audio_types.ts";
import type { BuiltRequest } from "../runtime/build_request.ts";
import type { MixerNodes } from "../runtime/runtime_types.ts";
import type { Ducking } from "../mixer/ducking.ts";
import { dbToGain } from "../mixer/gain_math.ts";
import { makeSoundId, nextGeneration, soundIdSlot } from "./sound_ids.ts";
import { VoicePool } from "./voice_pool.ts";
import { VoiceSlot } from "./voice_slots.ts";
import { writeSpatialVoice } from "../spatial/spatial_system.ts";
import type { ListenerState } from "../spatial/listener_pose.ts";

/** What the player needs from the runtime. */
export interface VoicePlayerDeps {
  readonly context: BaseAudioContext;
  readonly mixer: MixerNodes;
  readonly ducking: Ducking;
  readonly listener: ListenerState;
  readonly emitCaption: (cue: CaptionCue) => void;
  /** Called right after a voice's source starts (automation's recent plays); optional. */
  readonly voiceStarted?: (slot: VoiceSlot) => void;
}

/** Owns the pool and the slots; every pool voice goes through here. */
export class VoicePlayer {
  readonly #deps: VoicePlayerDeps;
  readonly pool: VoicePool;
  /** One slot per SoundId slot (the last is never granted: facade-pending ids). */
  readonly slots: readonly VoiceSlot[] = Array.from(
    { length: SOUND_ID_SLOTS },
    (_, index) => new VoiceSlot(index),
  );
  #running = false;
  #panningModel: PanningModelType = "equalpower";
  #stolen = 0;
  #refused = 0;
  #dropped = 0;

  constructor(deps: VoicePlayerDeps, capacity: number) {
    this.#deps = deps;
    this.pool = new VoicePool(capacity);
  }

  /** Pool and drop counters (decode and SFX counts come from elsewhere). */
  stats(): Pick<AudioRuntimeStats, "voices" | "maxVoices" | "stolen" | "refused" | "dropped"> {
    return {
      voices: this.pool.active,
      maxVoices: this.pool.capacity,
      stolen: this.#stolen,
      refused: this.#refused,
      dropped: this.#dropped,
    };
  }

  /**
   * Starts a voice. Before running, one-shots return 0 and loops wait for the unlock; a buffer that
   * is still loading reserves the slot (a one-shot later than LATE_PLAY_WINDOW_S is dropped).
   */
  play(built: BuiltRequest, buffer: AudioBuffer | Promise<AudioBuffer | null>): SoundId {
    const request = built.request;
    if (!this.#running && !request.loop) return 0;
    const now = this.#deps.context.currentTime;
    const grant = this.pool.request({
      key: request.key,
      priority: request.priority,
      maxPerKey: request.maxPerKey,
      now,
    });
    if (grant.kind === "refused") {
      this.#refused++;
      return 0;
    }
    const slot = this.slots[grant.slot];
    if (grant.kind === "steal") {
      this.#stolen++;
      this.#retire(slot, STEAL_FADE_S, now);
    }
    this.pool.occupy(slot.index, request.key, request.priority, now);
    slot.generation = nextGeneration(slot.generation);
    slot.id = makeSoundId(slot.index, slot.generation);
    slot.request = request;
    slot.ownDb = request.volumeDb - built.optionDb;
    slot.optionDb = built.optionDb;
    slot.ownRate = request.playbackRate / built.optionPitch;
    slot.optionPitch = built.optionPitch;
    slot.requestedAt = now;
    slot.entity = request.spatial?.entity ?? null;
    const position = request.spatial?.position;
    if (position) {
      slot.position.x = position.x;
      slot.position.y = position.y;
      slot.position.z = position.z;
    }
    const id = slot.id;
    if (buffer instanceof Promise) {
      slot.state = "loading";
      buffer.then((ready) => this.#arrived(slot, id, ready), () => this.#arrived(slot, id, null));
    } else this.#ready(slot, buffer, now);
    return id;
  }

  /** The lifecycle reports whether the context runs; `true` starts waiting voices. */
  setRunning(running: boolean): void {
    this.#running = running;
    if (!running) return;
    const now = this.#deps.context.currentTime;
    for (const slot of this.slots) if (slot.state === "waiting") this.#start(slot, now);
  }

  /** Stops a voice with a fade (default 20 ms); stale ids are ignored. */
  stop(id: SoundId, fadeS = DEFAULT_STOP_FADE_S): void {
    const slot = this.#slotOf(id);
    if (slot !== null) this.#stopSlot(slot, fadeS);
  }

  /** Stops every voice, or every voice on `bus`. */
  stopAll(bus?: PlayBusName, fadeS = DEFAULT_STOP_FADE_S): void {
    for (const slot of this.slots) {
      if (slot.busy && (bus === undefined || slot.request?.bus === bus)) {
        this.#stopSlot(slot, fadeS);
      }
    }
  }

  /** True while the voice is loading, waiting or playing (false once stopping or ended). */
  isPlaying(id: SoundId): boolean {
    const slot = this.#slotOf(id);
    return slot !== null && slot.state !== "stopping";
  }

  /**
   * Listener-relative yaw of a playing spatial voice (radians: 0 ahead, +π/2 right, ±π behind;
   * from the last panner write), NaN when the id is stale, not started or not spatial.
   */
  voiceYaw(id: SoundId): number {
    const slot = this.#slotOf(id);
    return slot !== null && slot.state === "playing" && slot.spatial ? slot.yaw : NaN;
  }

  /** Replaces the play's `volumeDb` option, ramped over `fadeS`. */
  setVolume(id: SoundId, volumeDb: number, fadeS = 0): void {
    const slot = this.#slotOf(id);
    if (slot === null || !Number.isFinite(volumeDb)) return;
    slot.optionDb = volumeDb;
    if (slot.state !== "playing" || slot.voiceGain === null) return;
    const now = this.#deps.context.currentTime;
    const gain = slot.voiceGain.gain;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(dbToGain(slot.ownDb + volumeDb), now, rampConstant(fadeS));
  }

  /**
   * Replaces the play's `pitch` option, ramped over `fadeS`. A one-shot's end moves with the new
   * rate, so it is not reaped before its buffer finished.
   */
  setPitch(id: SoundId, pitch: number, fadeS = 0): void {
    const slot = this.#slotOf(id);
    if (slot === null || !Number.isFinite(pitch) || !(pitch > 0)) return;
    const oldRate = slot.ownRate * slot.optionPitch;
    slot.optionPitch = pitch;
    if (slot.state !== "playing" || slot.source === null) return;
    const now = this.#deps.context.currentTime;
    const newRate = slot.ownRate * pitch;
    const timeConstant = rampConstant(fadeS);
    const rate = slot.source.playbackRate;
    rate.cancelScheduledValues(now);
    rate.setTargetAtTime(newRate, now, timeConstant);
    const request = slot.request!;
    if (request.loop || !Number.isFinite(slot.endTime)) return;
    // Buffer seconds left, then the latest end the exponential rate ramp allows: the rate stays
    // between the old and the new one, so this is never before the real end (onended comes first).
    const from = Math.max(now, slot.startTime);
    const remaining = Math.max(0, slot.endTime - from) * oldRate;
    const rampLag = Math.max(0, (newRate - oldRate) * timeConstant);
    slot.endTime = from + (remaining + rampLag) / newRate;
    this.#deps.ducking.voiceStarted(
      slot.index,
      request.bus,
      slot.startTime,
      slot.endTime,
      request.duckMusicDb,
      now,
    );
  }

  /** Frees every voice whose end has passed. Allocation-free. */
  reap(now: number): void {
    const slots = this.slots;
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if ((slot.state === "playing" || slot.state === "stopping") && slot.endTime <= now) {
        this.#release(slot);
      }
    }
  }

  /** The voice cap; voices over it stop (lowest priority first). */
  setCapacity(capacity: number): void {
    const now = this.#deps.context.currentTime;
    for (const index of this.pool.setCapacity(capacity)) {
      this.#stolen++;
      this.#retire(this.slots[index], STEAL_FADE_S, now);
      this.slots[index].clear();
    }
  }

  /** The panning model of every pooled panner (HRTF on Quality high). */
  setPanningModel(model: PanningModelType): void {
    this.#panningModel = model;
    for (const slot of this.slots) if (slot.panner !== null) slot.panner.panningModel = model;
  }

  /** Stops every voice at once and disconnects the chains. */
  dispose(): void {
    for (const slot of this.slots) {
      try {
        slot.source?.stop();
      } catch { /* not started */ }
      slot.disconnect();
    }
  }

  #slotOf(id: SoundId): VoiceSlot | null {
    const index = soundIdSlot(id);
    if (index < 0) return null;
    const slot = this.slots[index];
    return slot.id === id && slot.busy ? slot : null;
  }

  #arrived(slot: VoiceSlot, id: SoundId, buffer: AudioBuffer | null): void {
    if (slot.id !== id || slot.state !== "loading") return;
    const now = this.#deps.context.currentTime;
    const late = now - slot.requestedAt > LATE_PLAY_WINDOW_S;
    if (buffer === null || (late && !slot.request!.loop)) {
      if (buffer !== null) this.#dropped++;
      this.pool.release(slot.index);
      slot.clear();
      return;
    }
    this.#ready(slot, buffer, now);
  }

  #ready(slot: VoiceSlot, buffer: AudioBuffer, now: number): void {
    if (!this.#running && !slot.request!.loop) {
      // A one-shot whose buffer arrived while audio is suspended (a hidden page freezes the
      // clock, so it never counts as late) is dropped: only loops wait for audio to run.
      this.#dropped++;
      this.pool.release(slot.index);
      slot.clear();
      return;
    }
    slot.buffer = buffer;
    if (this.#running) this.#start(slot, now);
    else slot.state = "waiting";
  }

  #start(slot: VoiceSlot, now: number): void {
    const { context, mixer, ducking } = this.#deps;
    const request = slot.request!;
    const buffer = slot.buffer!;
    slot.connect(context, mixer, request, this.#panningModel);
    if (request.spatial !== null) writeSpatialVoice(slot, this.#deps.listener);
    const when = now + request.delayS;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = request.loop;
    const rate = slot.ownRate * slot.optionPitch;
    source.playbackRate.value = rate;
    const gain = slot.voiceGain!.gain;
    const target = dbToGain(slot.ownDb + slot.optionDb);
    gain.cancelScheduledValues(now);
    if (request.fadeInS > 0) {
      gain.setValueAtTime(0, when);
      gain.linearRampToValueAtTime(target, when + request.fadeInS);
    } else gain.setValueAtTime(target, when);
    slot.sendGain!.gain.value = BUS_REVERB_SEND[request.bus] * dbToGain(request.reverbSendDb);
    source.connect(slot.voiceGain!);
    const id = slot.id;
    source.onended = () => {
      if (slot.id === id) this.#release(slot);
    };
    source.start(when);
    slot.source = source;
    slot.state = "playing";
    slot.startTime = when;
    slot.endTime = request.loop ? Infinity : when + buffer.duration / rate;
    ducking.voiceStarted(slot.index, request.bus, when, slot.endTime, request.duckMusicDb, now);
    if (request.caption !== null) {
      this.#deps.emitCaption(captionStartCue(id, request, buffer.duration / rate, slot.yaw)!);
    }
    this.#deps.voiceStarted?.(slot);
  }

  #stopSlot(slot: VoiceSlot, fadeS: number): void {
    if (slot.state === "stopping") return;
    if (slot.state !== "playing") {
      this.pool.release(slot.index);
      slot.clear();
      return;
    }
    const now = this.#deps.context.currentTime;
    const fade = Math.max(0, Number.isFinite(fadeS) ? fadeS : DEFAULT_STOP_FADE_S);
    const gain = slot.voiceGain!.gain;
    if (typeof gain.cancelAndHoldAtTime === "function") gain.cancelAndHoldAtTime(now);
    else gain.cancelScheduledValues(now);
    gain.linearRampToValueAtTime(0, now + fade);
    slot.source!.stop(now + fade);
    this.#endEarly(slot, now + fade, now);
    slot.state = "stopping";
  }

  /**
   * Ends a stolen voice while the slot is reused: its source leaves the slot's chain and fades
   * through a detached gain straight into its Bus, starting at the level it had, so the next
   * voice's gain, panner or Bus never touches the tail. A voice not started yet stops at once.
   */
  #retire(slot: VoiceSlot, fadeS: number, now: number): void {
    if (slot.state === "playing" && slot.source !== null && slot.voiceGain !== null) {
      const source = slot.source;
      source.onended = null;
      source.disconnect();
      if (slot.startTime > now) {
        source.stop();
        slot.source = null;
        this.#endEarly(slot, now, now);
      } else {
        const level = slot.voiceGain.gain.value;
        const fade = this.#deps.context.createGain();
        source.connect(fade).connect(this.#deps.mixer.busInput(slot.request!.bus));
        fade.gain.setValueAtTime(level, now);
        fade.gain.linearRampToValueAtTime(0, now + fadeS);
        source.onended = () => fade.disconnect();
        source.stop(now + fadeS);
        slot.source = null;
        this.#endEarly(slot, now + fadeS, now);
      }
    }
    slot.clear();
  }

  /** Ducking and caption bookkeeping of a voice that ends before its natural end. */
  #endEarly(slot: VoiceSlot, endS: number, now: number): void {
    const request = slot.request!;
    slot.endTime = Math.min(slot.endTime, endS);
    this.#deps.ducking.voiceEnded(slot.index, endS, true, now);
    const cue = request.caption !== null ? captionEndCue(slot.id, request) : null;
    if (cue !== null) this.#deps.emitCaption(cue);
  }

  #release(slot: VoiceSlot): void {
    if (!slot.busy) return;
    this.#deps.ducking.voiceEnded(slot.index, slot.endTime, false, this.#deps.context.currentTime);
    this.pool.release(slot.index);
    slot.clear();
  }
}

/**
 * The `setTargetAtTime` time constant of a volume or pitch change over `fadeS`: at least
 * MIX_RAMP_S, and MIX_RAMP_S for a non-finite fade (an AudioParam method throws on NaN).
 */
function rampConstant(fadeS: number): number {
  return (Number.isFinite(fadeS) && fadeS > MIX_RAMP_S ? fadeS : MIX_RAMP_S) / 3;
}
