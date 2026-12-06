/**
 * `createFakeAudioContext` (M14 contract §2.1): the `BaseAudioContext` subset the audio runtime
 * uses, for Deno unit tests. It records every node, connection and param automation event,
 * evaluates gain timelines and has a clock tests move by hand; it processes no samples.
 *
 * @module
 */

import {
  FakeAudioBuffer,
  FakeAudioBufferSourceNode,
  FakeAudioNode,
  FakeAudioParam,
  FakeBiquadFilterNode,
  type FakeClock,
  FakeConvolverNode,
  FakeDynamicsCompressorNode,
  FakeGainNode,
  FakePannerNode,
} from "./fake_nodes.ts";

/** Options of {@link createFakeAudioContext}. */
export interface FakeAudioContextOptions {
  /** Default 48000. */
  readonly sampleRate?: number;
  /** Initial state; default "running" (use "suspended" for lifecycle tests). */
  readonly state?: AudioContextState;
  /** When false, `resume()` resolves but leaves the state as it is (a refused autoplay). Default true. */
  readonly resumes?: boolean;
  /** Seconds of the buffer `decodeAudioData` returns (default 1); throw to simulate a failure. */
  readonly decodedDuration?: (bytes: ArrayBuffer) => number;
  /** `outputLatency`, s (default 0): the heard time lags `currentTime` by it. */
  readonly outputLatency?: number;
}

/** The fake's `performance.now()` at context time 0, ms (see `FakeAudioContext.performanceNow`). */
export const FAKE_PERFORMANCE_ORIGIN_MS = 1000;

/** `AudioListener` with the position, forward and up params. */
export class FakeAudioListener {
  readonly positionX: FakeAudioParam;
  readonly positionY: FakeAudioParam;
  readonly positionZ: FakeAudioParam;
  readonly forwardX: FakeAudioParam;
  readonly forwardY: FakeAudioParam;
  readonly forwardZ: FakeAudioParam;
  readonly upX: FakeAudioParam;
  readonly upY: FakeAudioParam;
  readonly upZ: FakeAudioParam;
  constructor(clock: FakeClock) {
    this.positionX = new FakeAudioParam(clock, 0);
    this.positionY = new FakeAudioParam(clock, 0);
    this.positionZ = new FakeAudioParam(clock, 0);
    this.forwardX = new FakeAudioParam(clock, 0);
    this.forwardY = new FakeAudioParam(clock, 0);
    this.forwardZ = new FakeAudioParam(clock, -1);
    this.upX = new FakeAudioParam(clock, 0);
    this.upY = new FakeAudioParam(clock, 1);
    this.upZ = new FakeAudioParam(clock, 0);
  }
}

/** The fake context; cast with {@link FakeAudioContext.asContext} where a real type is expected. */
export class FakeAudioContext implements FakeClock {
  readonly sampleRate: number;
  readonly destination: FakeAudioNode;
  readonly listener: FakeAudioListener;
  /** Every node created, in creation order. */
  readonly nodes: FakeAudioNode[] = [];
  /** `decodeAudioData` calls. */
  decodeCalls = 0;
  /** `resume()` calls. */
  resumeCalls = 0;
  /** `suspend()` calls. */
  suspendCalls = 0;
  /** Set to make `resume()` move to "running" (true) or stay (false). */
  resumes: boolean;
  /** Module URLs passed to `audioWorklet.addModule`, in order. */
  readonly addedModules: string[] = [];
  /** Set to make `audioWorklet.addModule` reject (a blocked or missing worklet file). */
  failAddModule = false;
  readonly audioWorklet: { addModule(url: string): Promise<void> } = {
    addModule: (url) => {
      this.addedModules.push(url);
      return this.failAddModule ? Promise.reject(new Error("blocked")) : Promise.resolve();
    },
  };
  onstatechange: ((event: Event) => void) | null = null;
  /** Latency between the context clock and the output, s; the heard time is `currentTime` minus it. */
  outputLatency: number;
  /** `baseLatency`, s (default 0). */
  baseLatency = 0;
  /**
   * False makes `getOutputTimestamp()` report no running output (zeros), as a context does before
   * it runs; the heard time then falls back to `currentTime − outputLatency`. Default true.
   */
  outputRunning = true;
  /**
   * When set, `getOutputTimestamp()` returns a copy of this instead of the live position: a stale
   * timestamp, as a suspended context keeps reporting its last position. Default null.
   */
  outputTimestamp: AudioTimestamp | null = null;
  #time = 0;
  #state: AudioContextState;
  readonly #listeners = new Set<() => void>();
  readonly #decodedDuration: (bytes: ArrayBuffer) => number;

  constructor(options: FakeAudioContextOptions = {}) {
    this.sampleRate = options.sampleRate ?? 48000;
    this.#state = options.state ?? "running";
    this.resumes = options.resumes ?? true;
    this.#decodedDuration = options.decodedDuration ?? (() => 1);
    this.outputLatency = options.outputLatency ?? 0;
    this.destination = new FakeAudioNode(this, "destination");
    this.destination.numberOfOutputs = 0;
    this.listener = new FakeAudioListener(this);
  }

  /** This context typed as the Web Audio interface it stands in for. */
  asContext(): AudioContext {
    return this as unknown as AudioContext;
  }

  get currentTime(): number {
    return this.#time;
  }
  get state(): AudioContextState {
    return this.#state;
  }

  /**
   * The fake's `performance.now()`: {@link FAKE_PERFORMANCE_ORIGIN_MS} plus the context time in ms,
   * so performance and audio time advance together when tests move the clock.
   */
  performanceNow(): number {
    return FAKE_PERFORMANCE_ORIGIN_MS + this.#time * 1000;
  }

  /**
   * `{ contextTime, performanceTime }` of the sample leaving the output now: the context time
   * `outputLatency` ago at {@link performanceNow}; zeros while `outputRunning` is false; a copy of
   * {@link outputTimestamp} when set. Like a browser, every call returns a fresh object, so
   * allocation gates see a caller that reads it every Frame.
   */
  getOutputTimestamp(): AudioTimestamp {
    if (this.outputTimestamp !== null) return { ...this.outputTimestamp };
    // Nothing has left the output before the first `outputLatency` seconds.
    if (!this.outputRunning || this.#time < this.outputLatency) {
      return { contextTime: 0, performanceTime: 0 };
    }
    return {
      contextTime: Math.max(0, this.#time - this.outputLatency),
      performanceTime: this.performanceNow(),
    };
  }

  /** Records a node (called by node constructors). */
  register(node: FakeAudioNode): void {
    this.nodes.push(node);
  }

  /** The nodes of one kind ("gain", "panner", "bufferSource", ...). */
  nodesOf<T extends FakeAudioNode = FakeAudioNode>(kind: string): T[] {
    return this.nodes.filter((node) => node.kind === kind) as T[];
  }

  /**
   * Moves the clock forward and fires `onended` of every source that ended by then. With a
   * constant `seconds` it allocates nothing when no source ends, so allocation gates may move the
   * clock with it.
   */
  advance(seconds: number): void {
    this.#time += seconds;
    this.#fireEnded();
  }

  /** Sets the clock and fires `onended` of every source that ended by then. */
  setTime(time: number): void {
    this.#time = time;
    this.#fireEnded();
  }

  /** Fires `onended` of every source that ended by the clock's time. */
  #fireEnded(): void {
    const nodes = this.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!(node instanceof FakeAudioBufferSourceNode) || node.ended) continue;
      if (node.endTime() <= this.#time) {
        node.ended = true;
        node.onended?.(new Event("ended"));
      }
    }
  }

  /** Forces a state and dispatches `statechange` (Safari's "interrupted" included). */
  setState(state: AudioContextState | "interrupted"): void {
    this.#state = state as AudioContextState;
    this.onstatechange?.(new Event("statechange"));
    for (const listener of this.#listeners) listener();
  }

  addEventListener(type: string, listener: () => void): void {
    if (type === "statechange") this.#listeners.add(listener);
  }
  removeEventListener(type: string, listener: () => void): void {
    if (type === "statechange") this.#listeners.delete(listener);
  }

  resume(): Promise<void> {
    this.resumeCalls++;
    if (this.resumes && this.#state !== "running" && this.#state !== "closed") {
      this.setState("running");
    }
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.suspendCalls++;
    if (this.#state === "running") this.setState("suspended");
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.setState("closed");
    return Promise.resolve();
  }

  createGain(): FakeGainNode {
    return new FakeGainNode(this);
  }
  createBiquadFilter(): FakeBiquadFilterNode {
    return new FakeBiquadFilterNode(this);
  }
  createDynamicsCompressor(): FakeDynamicsCompressorNode {
    return new FakeDynamicsCompressorNode(this);
  }
  createPanner(): FakePannerNode {
    return new FakePannerNode(this);
  }
  createConvolver(): FakeConvolverNode {
    return new FakeConvolverNode(this);
  }
  createBufferSource(): FakeAudioBufferSourceNode {
    return new FakeAudioBufferSourceNode(this);
  }
  createBuffer(numberOfChannels: number, length: number, sampleRate: number): FakeAudioBuffer {
    return new FakeAudioBuffer({ numberOfChannels, length, sampleRate });
  }

  /** Resolves with a silent mono buffer of `decodedDuration(bytes)` seconds (default 1). */
  decodeAudioData(bytes: ArrayBuffer): Promise<FakeAudioBuffer> {
    this.decodeCalls++;
    try {
      const seconds = this.#decodedDuration(bytes);
      const length = Math.max(1, Math.round(seconds * this.sampleRate));
      return Promise.resolve(this.createBuffer(1, length, this.sampleRate));
    } catch (error) {
      return Promise.reject(error);
    }
  }
}

/** Creates a fake `BaseAudioContext` for unit tests (see {@link FakeAudioContext}). */
export function createFakeAudioContext(options: FakeAudioContextOptions = {}): FakeAudioContext {
  return new FakeAudioContext(options);
}
