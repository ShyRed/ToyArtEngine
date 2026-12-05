/**
 * Test support of the sound sources, over the shared `@toyart/audio/testing` fakes: a synth
 * environment that records offline contexts and worklet nodes, and a recording
 * {@link AudioRuntimeCore}. Tests only.
 *
 * @module
 */

import type { Logger } from "@toyart/core";
import type { CaptionCue, ListenerPose, PlayBusName, SoundId } from "../audio_types.ts";
import type {
  AudioRuntimeCore,
  BedChannel,
  MixerNodes,
  ResolvedAudioFeel,
  ResolvedPlay,
} from "../runtime/runtime_types.ts";
import type { SynthEnvironment } from "../synth/offline_render.ts";
import {
  createFakeAudioContext,
  type FakeAudioContext,
  FakeAudioWorkletNode,
  type FakeGainNode,
  FakeOfflineAudioContext,
} from "../../testing.ts";

/** A synth environment over the fakes, recording every context and node. */
export interface FakeSynthEnvironment {
  readonly environment: SynthEnvironment;
  readonly offlineContexts: FakeOfflineAudioContext[];
  readonly workletNodes: FakeAudioWorkletNode[];
  /** Makes the next offline contexts' addModule reject. */
  failAddModule: boolean;
}

/** Creates a {@link FakeSynthEnvironment}. */
export function createFakeSynthEnvironment(): FakeSynthEnvironment {
  const fake: FakeSynthEnvironment = {
    offlineContexts: [],
    workletNodes: [],
    failAddModule: false,
    environment: {
      moduleUrl: "test://toy-synth-processor.js",
      createOfflineContext: (length, sampleRate) => {
        const context = new FakeOfflineAudioContext(length, sampleRate);
        context.failAddModule = fake.failAddModule;
        fake.offlineContexts.push(context);
        return context as unknown as OfflineAudioContext;
      },
      createWorkletNode: (context, name, options) => {
        const node = new FakeAudioWorkletNode(
          context as unknown as FakeAudioContext,
          name,
          options,
        );
        fake.workletNodes.push(node);
        return node as unknown as AudioWorkletNode;
      },
    },
  };
  return fake;
}

/** A recorded `playRef` call. */
export interface PlayRefRecord {
  readonly sound: string;
  readonly request: Parameters<AudioRuntimeCore["playRef"]>[1];
}

/** A recording bed channel. */
export class FakeBedChannel implements BedChannel {
  readonly buffer: AudioBuffer;
  readonly volumes: { readonly volumeDb: number; readonly rampS: number }[] = [];
  playing = true;
  stoppedWithFadeS: number | null = null;
  constructor(buffer: AudioBuffer) {
    this.buffer = buffer;
  }
  setVolumeDb(volumeDb: number, rampS: number): void {
    this.volumes.push({ volumeDb, rampS });
  }
  stop(fadeS: number): void {
    this.playing = false;
    this.stoppedWithFadeS = fadeS;
  }
}

/** The Diorama-like Audio Feel the fakes use. */
export const FAKE_FEEL: ResolvedAudioFeel = {
  reverb: { decayS: 1.4, wet: 0.14 },
  buses: { music: 0, sfx: 0, ui: 0, ambience: 0 },
  listener: "target",
  stereoWidth: 1,
  sfx: { pitchSemitones: 0, roles: { pickup: "sfx.plink", land: "sfx.feltThump" } },
};

/** A recording runtime core over a fake context. */
export interface FakeCore extends AudioRuntimeCore {
  readonly fakeContext: FakeAudioContext;
  readonly buses: Record<PlayBusName, FakeGainNode>;
  readonly reverbInputNode: FakeGainNode;
  readonly reverbReturnNode: FakeGainNode;
  readonly lowpasses: number[];
  readonly plays: PlayRefRecord[];
  readonly beds: FakeBedChannel[];
  readonly captions: CaptionCue[];
  readonly warnings: string[];
  listener: ListenerPose;
}

/** Creates a {@link FakeCore}. */
export function createFakeCore(sampleRate = 48000): FakeCore {
  const context = createFakeAudioContext({ sampleRate });
  const buses = {
    music: context.createGain(),
    sfx: context.createGain(),
    ui: context.createGain(),
    ambience: context.createGain(),
    voice: context.createGain(),
  };
  const reverbInputNode = context.createGain();
  const reverbReturnNode = context.createGain();
  const lowpasses: number[] = [];
  const mixer: MixerNodes = {
    busInput: (bus) => buses[bus] as unknown as AudioNode,
    reverbInput: reverbInputNode as unknown as AudioNode,
    reverbReturn: reverbReturnNode as unknown as AudioNode,
    setZoneLowpass: (hz) => lowpasses.push(hz),
  };
  const warnings: string[] = [];
  const message = (value: unknown) => value instanceof Error ? value.message : String(value);
  const log: Logger = {
    category: "audio.test",
    debug: () => {},
    info: () => {},
    warn: (value) => warnings.push(message(value)),
    error: (value) => warnings.push(message(value)),
    enabled: () => true,
  };
  const plays: PlayRefRecord[] = [];
  const beds: FakeBedChannel[] = [];
  const captions: CaptionCue[] = [];
  let nextId = 1;
  return {
    context: context as unknown as BaseAudioContext,
    fakeContext: context,
    mixer,
    log,
    buses,
    reverbInputNode,
    reverbReturnNode,
    lowpasses,
    plays,
    beds,
    captions,
    warnings,
    listener: { position: { x: 0, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 } },
    feel: FAKE_FEEL,
    now: () => context.currentTime,
    playBuffer: (_buffer: AudioBuffer, _request: ResolvedPlay): SoundId => nextId++,
    playBed: (buffer) => {
      const channel = new FakeBedChannel(buffer);
      beds.push(channel);
      return channel;
    },
    playRef: (sound, request) => {
      plays.push({ sound, request });
      return nextId++;
    },
    loadBuffer: () => Promise.reject(new Error("no audio Assets in the fake core")),
    emitCaption: (cue) => captions.push(cue),
  };
}
