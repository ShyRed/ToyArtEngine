/**
 * `@toyart/audio/testing`: helpers for audio unit tests (M14 contract §2.1). Not part of the
 * runtime API and never imported by runtime code.
 *
 * - {@linkcode createFakeAudioContext}: a `BaseAudioContext` stand-in that records nodes,
 *   connections and param automation and evaluates gain timelines on a hand-moved clock.
 * - {@linkcode ParamTimeline}: the automation evaluator behind every fake param.
 *
 * @module
 */

export {
  createFakeAudioContext,
  FakeAudioContext,
  type FakeAudioContextOptions,
  FakeAudioListener,
} from "./src/testing/fake_audio_context.ts";
export {
  FakeAudioBuffer,
  FakeAudioBufferSourceNode,
  FakeAudioNode,
  FakeAudioParam,
  FakeBiquadFilterNode,
  FakeConvolverNode,
  FakeDynamicsCompressorNode,
  FakeGainNode,
  FakePannerNode,
} from "./src/testing/fake_nodes.ts";
export { type AutomationEvent, ParamTimeline } from "./src/testing/gain_timeline.ts";
export {
  createFakeLifecycleEnvironment,
  type FakeLifecycleEnvironment,
} from "./src/testing/fake_environment.ts";
