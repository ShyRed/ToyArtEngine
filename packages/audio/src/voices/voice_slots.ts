/**
 * Pooled voice slots (M14 contract §6.3): each slot owns a reusable chain (voiceGain, PannerNode,
 * sendGain) created on first use and reconnected to the requested Bus; only the
 * `AudioBufferSourceNode` is new per play.
 *
 * ```text
 * source → voiceGain → [panner] → bus.input
 *                    ↘ sendGain → reverbInput
 * ```
 *
 * @module
 */

import type { Entity } from "@toyart/core";
import { PANNER_DEFAULTS } from "../audio_constants.ts";
import type { PlayBusName } from "../audio_types.ts";
import type { MutableVec3 } from "../spatial/listener_space.ts";
import type { MixerNodes, ResolvedPlay } from "../runtime/runtime_types.ts";

/** Where a slot is in a voice's life. */
export type VoiceSlotState =
  /** No voice. */
  | "free"
  /** Granted; the buffer is still loading or rendering. */
  | "loading"
  /** Buffer ready; waits for the context to run (loops before the unlock). */
  | "waiting"
  /** The source plays (or is scheduled to). */
  | "playing"
  /** Fading out after stop or steal; reaped at `endTime`. */
  | "stopping";

/** One slot of the voice pool and its pooled node chain. */
export class VoiceSlot {
  readonly index: number;
  generation = 0;
  /** The current SoundId, 0 when free. */
  id = 0;
  state: VoiceSlotState = "free";
  request: ResolvedPlay | null = null;
  buffer: AudioBuffer | null = null;
  source: AudioBufferSourceNode | null = null;
  voiceGain: GainNode | null = null;
  panner: PannerNode | null = null;
  sendGain: GainNode | null = null;
  /** The sound's own volume (defaults and jitter), dB; the voice plays `ownDb + optionDb`. */
  ownDb = 0;
  /** The `volumeDb` option (setVolume replaces it). */
  optionDb = 0;
  /** The sound's own playback rate (jitter, feel); the voice plays `ownRate × optionPitch`. */
  ownRate = 1;
  /** The `pitch` option (setPitch replaces it). */
  optionPitch = 1;
  /** Context time of the play request (late-play window). */
  requestedAt = 0;
  /** Context time the source starts. */
  startTime = 0;
  /** Context time the voice ends (Infinity for loops). */
  endTime = Infinity;
  /** The followed Entity, or null. */
  entity: Entity | null = null;
  /** The fixed or last known World Position of a spatial voice. */
  readonly position: MutableVec3 = { x: 0, y: 0, z: 0 };
  /** The World Position last written to the panner. */
  readonly lastWritten: MutableVec3 = { x: 0, y: 0, z: 0 };
  /** False until the panner got its first position. */
  written = false;
  /** Yaw of the last panner write (caption cues), radians. */
  yaw = 0;
  #connectedBus: PlayBusName | null = null;
  #throughPanner = false;

  constructor(index: number) {
    this.index = index;
  }

  /** True when a voice occupies the slot. */
  get busy(): boolean {
    return this.state !== "free";
  }

  /** True when the voice is spatial. */
  get spatial(): boolean {
    return this.request?.spatial != null;
  }

  /**
   * Creates the chain on first use and connects it for `request`: through a panner (configured
   * with the request's distances and `panningModel`) when spatial, to the request's Bus.
   */
  connect(
    context: BaseAudioContext,
    mixer: MixerNodes,
    request: ResolvedPlay,
    panningModel: PanningModelType,
  ): void {
    if (this.voiceGain === null) {
      this.voiceGain = context.createGain();
      this.sendGain = context.createGain();
      this.voiceGain.connect(this.sendGain);
      this.sendGain.connect(mixer.reverbInput);
    }
    const spatial = request.spatial;
    if (spatial !== null && this.panner === null) {
      this.panner = context.createPanner();
      this.panner.distanceModel = PANNER_DEFAULTS.distanceModel;
    }
    if (spatial !== null) {
      const panner = this.panner!;
      panner.panningModel = panningModel;
      panner.refDistance = spatial.refDistance;
      panner.maxDistance = spatial.maxDistance;
      panner.rolloffFactor = spatial.rolloff;
    }
    const throughPanner = spatial !== null;
    if (this.#connectedBus === request.bus && this.#throughPanner === throughPanner) return;
    const voiceGain = this.voiceGain;
    if (this.#connectedBus !== null) {
      if (this.#throughPanner) {
        voiceGain.disconnect(this.panner!);
        this.panner!.disconnect();
      } else voiceGain.disconnect(mixer.busInput(this.#connectedBus));
    }
    const input = mixer.busInput(request.bus);
    if (throughPanner) voiceGain.connect(this.panner!).connect(input);
    else voiceGain.connect(input);
    this.#connectedBus = request.bus;
    this.#throughPanner = throughPanner;
  }

  /** Clears the voice (keeps the chain and the generation). */
  clear(): void {
    if (this.source !== null) {
      this.source.onended = null;
      this.source.disconnect();
      this.source = null;
    }
    this.state = "free";
    this.id = 0;
    this.request = null;
    this.buffer = null;
    this.entity = null;
    this.written = false;
    this.endTime = Infinity;
  }

  /** Disconnects the chain. */
  disconnect(): void {
    this.clear();
    this.voiceGain?.disconnect();
    this.sendGain?.disconnect();
    this.panner?.disconnect();
    this.#connectedBus = null;
  }
}
