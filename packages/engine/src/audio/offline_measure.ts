/**
 * Offline audio measurements for automation (M14 contract §5.3, §5.5, §16.4): the ducking exit
 * criterion and the mono check, each rendered in an `OfflineAudioContext` through the real mixer
 * (no gesture needed, no audio device). Lazy: only `audio_lazy.ts` imports this module, because it
 * builds Web Audio graphs with `@toyart/audio/runtime`.
 *
 * Ducking: music plays on `music` from 0 s; a `voice` sound plays from 1.0 s to 2.0 s through the
 * voice pool on a muted `voice` Bus (a muted trigger still ducks). The RMS of the output over
 * 1.3–1.9 s compared with 0.2–0.8 s is the duck depth (6 dB ± 0.5 dB with the default rule).
 *
 * Mono: a source hard-panned left (signal in the left channel only) on `sfx`; with the master mono
 * stage on, left and right are equal.
 *
 * @module
 */

import {
  createAudioRuntime,
  createMixer,
  type ResolvedPlay,
  type SoundSources,
} from "@toyart/audio/runtime";

/** Sample rate of every measurement render. */
const MEASURE_RATE = 48000;
/** Amplitude of the test tones (well under the limiter threshold). */
const TONE_AMPLITUDE = 0.25;

/** A context that renders offline (`OfflineAudioContext`, or a test double). */
export interface RenderingContext extends BaseAudioContext {
  startRendering(): Promise<AudioBuffer>;
}

/** Creates the offline context of a measurement. */
export type OfflineContextFactory = (
  channels: number,
  length: number,
  sampleRate: number,
) => RenderingContext;

/** `new OfflineAudioContext(...)`; throws where Web Audio is missing. */
export function browserOfflineContext(
  channels: number,
  length: number,
  sampleRate: number,
): RenderingContext {
  const Offline = (globalThis as { OfflineAudioContext?: typeof OfflineAudioContext })
    .OfflineAudioContext;
  if (Offline === undefined) throw new Error("OfflineAudioContext is not available here");
  return new Offline(channels, length, sampleRate);
}

/** Root mean square of `samples` between `fromS` and `toS`, in dB (−Infinity for silence). */
export function rmsDb(samples: Float32Array, sampleRate: number, fromS: number, toS: number) {
  const from = Math.max(0, Math.floor(fromS * sampleRate));
  const to = Math.min(samples.length, Math.floor(toS * sampleRate));
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i] * samples[i];
  const rms = to > from ? Math.sqrt(sum / (to - from)) : 0;
  return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
}

/** Largest |left − right| of a stereo render. */
export function maxChannelDifference(left: Float32Array, right: Float32Array): number {
  let max = 0;
  for (let i = 0; i < left.length; i++) max = Math.max(max, Math.abs(left[i] - right[i]));
  return max;
}

/** A sine tone in channel 0 (and channel 1 unless `leftOnly`). */
function tone(
  context: BaseAudioContext,
  hz: number,
  seconds: number,
  leftOnly: boolean,
): AudioBuffer {
  const length = Math.round(seconds * context.sampleRate);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  const left = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    left[i] = TONE_AMPLITUDE * Math.sin(2 * Math.PI * hz * i / context.sampleRate);
  }
  if (!leftOnly) buffer.getChannelData(1).set(left);
  return buffer;
}

/** Sound sources that provide nothing: the measurements play buffers only. */
function noSources(): SoundSources {
  return {
    sfxBuffer: () => Promise.reject(new Error("no SFX Presets in a measurement")),
    sfx: {
      define() {},
      get: () => null,
      names: () => [],
      render: () => Promise.resolve(new Float32Array(0)),
    },
    synth: { play: () => 0, available: false },
    start: () => Promise.resolve(),
    updateZones() {},
    handleImpacts() {},
    reverbName: "feel",
    cachedVariants: 0,
    sfxWorklet: false,
    dispose() {},
  };
}

/** A pool voice request for a measurement buffer. */
function measurePlay(key: string, bus: "music" | "voice", loop: boolean, delayS: number) {
  const play: ResolvedPlay = {
    key,
    bus,
    volumeDb: 0,
    playbackRate: 1,
    loop,
    priority: 128,
    maxPerKey: 1,
    spatial: null,
    reverbSendDb: -120,
    duckMusicDb: 0,
    delayS,
    fadeInS: 0,
    caption: null,
    indicate: false,
  };
  return play;
}

/**
 * Builds the ducking scene on `context` (3 s): returns the runtime, whose music Bus duck gain the
 * unit tests read on the fake context.
 */
export function buildDuckingScene(context: BaseAudioContext) {
  const runtime = createAudioRuntime(context, {
    createSources: noSources,
    createOfflineContext: null,
  });
  runtime.setRunning(true);
  runtime.mixer.bus("voice").muted = true;
  runtime.playBuffer(tone(context, 220, 3, false), measurePlay("measure.music", "music", true, 0));
  runtime.playBuffer(tone(context, 660, 1, false), measurePlay("measure.voice", "voice", false, 1));
  return runtime;
}

/** §5.3: renders the ducking scene and returns the RMS before and during the duck, dB. */
export async function measureDucking(
  createContext: OfflineContextFactory = browserOfflineContext,
): Promise<{ quietDb: number; duckedDb: number }> {
  const context = createContext(2, 3 * MEASURE_RATE, MEASURE_RATE);
  buildDuckingScene(context);
  const rendered = await context.startRendering();
  const left = rendered.getChannelData(0);
  return {
    quietDb: rmsDb(left, rendered.sampleRate, 0.2, 0.8),
    duckedDb: rmsDb(left, rendered.sampleRate, 1.3, 1.9),
  };
}

/** Builds the mono scene on `context`: a hard-left tone on `sfx`, mono on or off; returns the mixer. */
export function buildMonoScene(context: BaseAudioContext, mono: boolean) {
  const mixer = createMixer(context);
  mixer.mono = mono;
  const source = context.createBufferSource();
  source.buffer = tone(context, 440, 0.25, true);
  source.connect(mixer.busInput("sfx"));
  source.start(0);
  return mixer;
}

/** §5.5: renders the mono scene and returns max |L − R|. */
export async function measureMono(
  mono: boolean,
  createContext: OfflineContextFactory = browserOfflineContext,
): Promise<number> {
  const context = createContext(2, Math.round(0.25 * MEASURE_RATE), MEASURE_RATE);
  buildMonoScene(context, mono);
  const rendered = await context.startRendering();
  return maxChannelDifference(rendered.getChannelData(0), rendered.getChannelData(1));
}
