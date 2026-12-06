/**
 * Fake Web Audio nodes for unit tests: they record connections and param automation and evaluate
 * gain timelines, but process no samples. Built by `createFakeAudioContext`.
 *
 * @module
 */

import { ParamTimeline } from "./gain_timeline.ts";

/** The clock and registry the fake nodes share with their context. */
export interface FakeClock {
  readonly currentTime: number;
  /** Called by every node constructor. */
  register(node: FakeAudioNode): void;
}

/**
 * Throws like a browser's AudioParam: TypeError for a non-finite argument, RangeError for a
 * negative time or time constant.
 */
function checkAutomation(value: number, time: number, timeConstant = 0): void {
  if (!Number.isFinite(value) || !Number.isFinite(time) || !Number.isFinite(timeConstant)) {
    throw new TypeError(`non-finite AudioParam automation (${value}, ${time}, ${timeConstant})`);
  }
  if (time < 0 || timeConstant < 0) {
    throw new RangeError(`negative AudioParam time (${time}, ${timeConstant})`);
  }
}

/** A recording `AudioParam`. Writes to `value` without automation set the initial value. */
export class FakeAudioParam {
  readonly #clock: FakeClock;
  /** Every scheduled event, in time order, and the evaluator. */
  readonly timeline: ParamTimeline;
  readonly defaultValue: number;
  readonly minValue = -3.4028234663852886e38;
  readonly maxValue = 3.4028234663852886e38;
  automationRate: AutomationRate = "a-rate";

  constructor(clock: FakeClock, initial: number) {
    this.#clock = clock;
    this.defaultValue = initial;
    this.timeline = new ParamTimeline(initial);
  }

  /** The value at the context's current time. */
  get value(): number {
    return this.timeline.valueAt(this.#clock.currentTime);
  }
  set value(value: number) {
    if (this.timeline.events.length === 0) this.timeline.setInitial(value);
    else this.timeline.insert({ type: "set", time: this.#clock.currentTime, value });
  }

  /** The value at any time (tests). */
  valueAt(time: number): number {
    return this.timeline.valueAt(time);
  }

  setValueAtTime(value: number, time: number): this {
    checkAutomation(value, time);
    this.timeline.insert({ type: "set", time, value });
    return this;
  }
  linearRampToValueAtTime(value: number, time: number): this {
    checkAutomation(value, time);
    this.timeline.insert({ type: "linear", time, value });
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number): this {
    checkAutomation(value, time);
    this.timeline.insert({ type: "exponential", time, value });
    return this;
  }
  setTargetAtTime(value: number, time: number, timeConstant: number): this {
    checkAutomation(value, time, timeConstant);
    this.timeline.insert({ type: "target", time, value, timeConstant });
    return this;
  }
  setValueCurveAtTime(values: Iterable<number>, time: number, duration: number): this {
    this.timeline.insert({ type: "curve", time, duration, values: [...values] });
    return this;
  }
  cancelScheduledValues(time: number): this {
    this.timeline.cancelFrom(time);
    return this;
  }
  cancelAndHoldAtTime(time: number): this {
    this.timeline.cancelAndHold(time);
    return this;
  }
}

/** A recording `AudioNode`: `kind` names the factory that made it. */
export class FakeAudioNode {
  readonly kind: string;
  readonly context: unknown;
  /** Nodes this node's output is connected to. */
  readonly outputs: Set<FakeAudioNode> = new Set();
  channelCount = 2;
  channelCountMode: ChannelCountMode = "max";
  channelInterpretation: ChannelInterpretation = "speakers";
  numberOfInputs = 1;
  numberOfOutputs = 1;

  constructor(clock: FakeClock, kind: string) {
    this.kind = kind;
    this.context = clock;
    clock.register(this);
  }

  connect<T>(destination: T): T {
    if (destination instanceof FakeAudioNode) this.outputs.add(destination);
    return destination;
  }

  disconnect(destination?: unknown): void {
    if (destination === undefined) this.outputs.clear();
    else if (destination instanceof FakeAudioNode) this.outputs.delete(destination);
  }

  /** True when this node's output reaches `target` through any path. */
  reaches(target: FakeAudioNode, seen: Set<FakeAudioNode> = new Set()): boolean {
    if (this === target) return true;
    if (seen.has(this)) return false;
    seen.add(this);
    for (const next of this.outputs) if (next.reaches(target, seen)) return true;
    return false;
  }
}

/** `GainNode`. */
export class FakeGainNode extends FakeAudioNode {
  readonly gain: FakeAudioParam;
  constructor(clock: FakeClock) {
    super(clock, "gain");
    this.gain = new FakeAudioParam(clock, 1);
  }
}

/** `BiquadFilterNode`. */
export class FakeBiquadFilterNode extends FakeAudioNode {
  type: BiquadFilterType = "lowpass";
  readonly frequency: FakeAudioParam;
  readonly Q: FakeAudioParam;
  readonly gain: FakeAudioParam;
  readonly detune: FakeAudioParam;
  constructor(clock: FakeClock) {
    super(clock, "biquad");
    this.frequency = new FakeAudioParam(clock, 350);
    this.Q = new FakeAudioParam(clock, 1);
    this.gain = new FakeAudioParam(clock, 0);
    this.detune = new FakeAudioParam(clock, 0);
  }
}

/** `DynamicsCompressorNode`. */
export class FakeDynamicsCompressorNode extends FakeAudioNode {
  readonly threshold: FakeAudioParam;
  readonly knee: FakeAudioParam;
  readonly ratio: FakeAudioParam;
  readonly attack: FakeAudioParam;
  readonly release: FakeAudioParam;
  readonly reduction = 0;
  constructor(clock: FakeClock) {
    super(clock, "compressor");
    this.threshold = new FakeAudioParam(clock, -24);
    this.knee = new FakeAudioParam(clock, 30);
    this.ratio = new FakeAudioParam(clock, 12);
    this.attack = new FakeAudioParam(clock, 0.003);
    this.release = new FakeAudioParam(clock, 0.25);
  }
}

/** `PannerNode`. */
export class FakePannerNode extends FakeAudioNode {
  panningModel: PanningModelType = "equalpower";
  distanceModel: DistanceModelType = "inverse";
  refDistance = 1;
  maxDistance = 10000;
  rolloffFactor = 1;
  coneInnerAngle = 360;
  coneOuterAngle = 360;
  coneOuterGain = 0;
  readonly positionX: FakeAudioParam;
  readonly positionY: FakeAudioParam;
  readonly positionZ: FakeAudioParam;
  readonly orientationX: FakeAudioParam;
  readonly orientationY: FakeAudioParam;
  readonly orientationZ: FakeAudioParam;
  constructor(clock: FakeClock) {
    super(clock, "panner");
    this.positionX = new FakeAudioParam(clock, 0);
    this.positionY = new FakeAudioParam(clock, 0);
    this.positionZ = new FakeAudioParam(clock, 0);
    this.orientationX = new FakeAudioParam(clock, 1);
    this.orientationY = new FakeAudioParam(clock, 0);
    this.orientationZ = new FakeAudioParam(clock, 0);
  }
}

/** `ConvolverNode`. */
export class FakeConvolverNode extends FakeAudioNode {
  buffer: FakeAudioBuffer | null = null;
  normalize = true;
  constructor(clock: FakeClock) {
    super(clock, "convolver");
  }
}

/** `AudioBuffer` with real sample arrays. */
export class FakeAudioBuffer {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly #channels: Float32Array[];

  constructor(options: AudioBufferOptions) {
    this.sampleRate = options.sampleRate;
    this.length = options.length;
    this.numberOfChannels = options.numberOfChannels ?? 1;
    this.#channels = Array.from(
      { length: this.numberOfChannels },
      () => new Float32Array(this.length),
    );
  }

  get duration(): number {
    return this.length / this.sampleRate;
  }
  getChannelData(channel: number): Float32Array {
    return this.#channels[channel];
  }
  copyToChannel(source: Float32Array, channel: number, offset = 0): void {
    this.#channels[channel].set(source.subarray(0, this.length - offset), offset);
  }
  copyFromChannel(target: Float32Array, channel: number, offset = 0): void {
    target.set(this.#channels[channel].subarray(offset, offset + target.length));
  }
}

/** `AudioBufferSourceNode`: records start and stop; the context fires `onended`. */
export class FakeAudioBufferSourceNode extends FakeAudioNode {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate: FakeAudioParam;
  readonly detune: FakeAudioParam;
  onended: ((event: Event) => void) | null = null;
  /** `start(when)`, or null before start. */
  startedAt: number | null = null;
  startOffset = 0;
  /** `stop(when)`, or null. */
  stoppedAt: number | null = null;
  /** True once `onended` fired. */
  ended = false;

  constructor(clock: FakeClock) {
    super(clock, "bufferSource");
    this.numberOfInputs = 0;
    this.playbackRate = new FakeAudioParam(clock, 1);
    this.detune = new FakeAudioParam(clock, 0);
  }

  start(when = 0, offset = 0): void {
    if (this.startedAt !== null) throw new Error("start() called twice");
    this.startedAt = when;
    this.startOffset = offset;
  }
  stop(when = 0): void {
    // Like the browser: InvalidStateError for stop() before start().
    if (this.startedAt === null) throw new Error("stop() called before start()");
    this.stoppedAt = when;
  }

  /** When this source ends on its own or by `stop`, Infinity for an unstopped loop. */
  endTime(): number {
    if (this.startedAt === null) return Infinity;
    let end = this.stoppedAt ?? Infinity;
    if (!this.loop && this.buffer !== null) {
      end = Math.min(
        end,
        this.#naturalEnd(this.startedAt, this.buffer.duration - this.startOffset),
      );
    }
    return end;
  }

  /** When `length` buffer seconds have played from `start`, following playbackRate automation. */
  #naturalEnd(start: number, length: number): number {
    const rate = this.playbackRate;
    if (rate.timeline.events.length === 0) return start + length / (rate.valueAt(start) || 1);
    // Automated rate (setPitch): integrate it in 1 ms steps.
    const step = 0.001;
    let played = 0;
    let time = start;
    while (played < length && time - start < 3600) {
      played += Math.max(0, rate.valueAt(time + step / 2)) * step;
      time += step;
    }
    return time;
  }
}
