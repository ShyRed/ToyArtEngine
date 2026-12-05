/**
 * Test fakes of the sound sources: a minimal Web Audio context (gains, convolvers, buffers,
 * worklet nodes, offline renders through the real `ToySynthCore`) and a recording
 * {@link AudioRuntimeCore}. Local to the sound sources until the package's shared
 * `@toyart/audio/testing` fake exists; tests only.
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
import { ToySynthCore, type ToySynthOptions } from "../synth/toy_synth_core.ts";

/** A recorded `AudioParam` automation event. */
export interface ParamEvent {
  readonly type: "setTargetAtTime" | "setValueAtTime";
  readonly value: number;
  readonly time: number;
  readonly timeConstant: number;
}

/** An `AudioParam` that records automation; `value` jumps to the last target. */
export class FakeParam {
  value: number;
  readonly events: ParamEvent[] = [];
  constructor(value: number) {
    this.value = value;
  }
  setTargetAtTime(value: number, time: number, timeConstant: number): this {
    this.events.push({ type: "setTargetAtTime", value, time, timeConstant });
    this.value = value;
    return this;
  }
  setValueAtTime(value: number, time: number): this {
    this.events.push({ type: "setValueAtTime", value, time, timeConstant: 0 });
    this.value = value;
    return this;
  }
}

/** An `AudioNode` that records its connections. */
export class FakeNode {
  readonly kind: string;
  readonly connections: FakeNode[] = [];
  disconnected = false;
  constructor(kind: string) {
    this.kind = kind;
  }
  connect<T>(destination: T): T {
    this.connections.push(destination as unknown as FakeNode);
    return destination;
  }
  disconnect(): void {
    this.disconnected = true;
    this.connections.length = 0;
  }
}

/** A `GainNode`. */
export class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
  constructor() {
    super("gain");
  }
}

/** A `ConvolverNode`. */
export class FakeConvolver extends FakeNode {
  buffer: FakeBuffer | null = null;
  normalize = true;
  constructor() {
    super("convolver");
  }
}

/** An `AudioBuffer`. */
export class FakeBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly #channels: Float32Array[];
  constructor(channels: number, length: number, sampleRate: number) {
    this.numberOfChannels = channels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.#channels = Array.from({ length: channels }, () => new Float32Array(length));
  }
  get duration(): number {
    return this.length / this.sampleRate;
  }
  getChannelData(channel: number): Float32Array {
    return this.#channels[channel];
  }
  copyToChannel(source: Float32Array, channel: number): void {
    this.#channels[channel].set(source.subarray(0, this.length));
  }
}

/** A live or offline context. */
export class FakeContext {
  readonly sampleRate: number;
  /** The clock in a typed array, so advancing it in allocation gates boxes no double. */
  readonly #clock = new Float64Array(1);
  readonly destination = new FakeNode("destination");
  readonly created: FakeNode[] = [];
  readonly addedModules: string[] = [];
  failAddModule = false;
  readonly audioWorklet = {
    addModule: (url: string): Promise<void> => {
      this.addedModules.push(url);
      return this.failAddModule ? Promise.reject(new Error("blocked")) : Promise.resolve();
    },
  };
  constructor(sampleRate = 48000) {
    this.sampleRate = sampleRate;
  }
  get currentTime(): number {
    return this.#clock[0];
  }
  set currentTime(seconds: number) {
    this.#clock[0] = seconds;
  }
  /** Advances the clock by `seconds`. */
  advance(seconds: number): void {
    this.#clock[0] += seconds;
  }
  createGain(): FakeGain {
    return this.#track(new FakeGain());
  }
  createConvolver(): FakeConvolver {
    return this.#track(new FakeConvolver());
  }
  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(channels, length, sampleRate);
  }
  #track<T extends FakeNode>(node: T): T {
    this.created.push(node);
    return node;
  }
}

/** An `AudioWorkletNode`: keeps its options and posted messages. */
export class FakeWorkletNode extends FakeNode {
  readonly options: AudioWorkletNodeOptions;
  readonly messages: unknown[] = [];
  readonly port = { postMessage: (message: unknown) => this.messages.push(message) };
  constructor(options: AudioWorkletNodeOptions) {
    super("worklet");
    this.options = options;
  }
}

/** An `OfflineAudioContext` whose render runs the real `ToySynthCore` of its worklet node. */
export class FakeOfflineContext extends FakeContext {
  readonly length: number;
  node: FakeWorkletNode | null = null;
  constructor(length: number, sampleRate: number) {
    super(sampleRate);
    this.length = length;
  }
  startRendering(): Promise<FakeBuffer> {
    const buffer = new FakeBuffer(1, this.length, this.sampleRate);
    if (this.node === null) return Promise.resolve(buffer);
    const core = new ToySynthCore(
      this.node.options.processorOptions as ToySynthOptions,
      this.sampleRate,
    );
    const out = buffer.getChannelData(0);
    const block = new Float32Array(128);
    for (let frame = 0; frame < this.length; frame += 128) {
      core.process(block, frame);
      out.set(block.subarray(0, Math.min(128, this.length - frame)), frame);
    }
    return Promise.resolve(buffer);
  }
}

/** A synth environment over the fakes, recording every context and node. */
export interface FakeSynthEnvironment {
  readonly environment: SynthEnvironment;
  readonly offlineContexts: FakeOfflineContext[];
  readonly workletNodes: FakeWorkletNode[];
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
        const context = new FakeOfflineContext(length, sampleRate);
        context.failAddModule = fake.failAddModule;
        fake.offlineContexts.push(context);
        return context as unknown as OfflineAudioContext;
      },
      createWorkletNode: (context, _name, options) => {
        const node = new FakeWorkletNode(options);
        if (context instanceof FakeOfflineContext) context.node = node;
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

/** A recording runtime core over a {@link FakeContext}. */
export interface FakeCore extends AudioRuntimeCore {
  readonly fakeContext: FakeContext;
  readonly buses: Record<PlayBusName, FakeGain>;
  readonly reverbInputNode: FakeGain;
  readonly reverbReturnNode: FakeGain;
  readonly lowpasses: number[];
  readonly plays: PlayRefRecord[];
  readonly beds: FakeBedChannel[];
  readonly captions: CaptionCue[];
  readonly warnings: string[];
  listener: ListenerPose;
}

/** Creates a {@link FakeCore}. */
export function createFakeCore(sampleRate = 48000): FakeCore {
  const context = new FakeContext(sampleRate);
  const buses = {
    music: new FakeGain(),
    sfx: new FakeGain(),
    ui: new FakeGain(),
    ambience: new FakeGain(),
    voice: new FakeGain(),
  };
  const reverbInputNode = new FakeGain();
  const reverbReturnNode = new FakeGain();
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
    emitCaption: (cue) => captions.push(cue),
  };
}
