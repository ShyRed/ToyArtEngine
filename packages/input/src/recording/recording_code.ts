/**
 * The Input Recording code that loads on demand (M22 contract §2.3): the recorder, the replayer
 * and the recording checks. Only `recording_loader.ts` imports this module, through `import()`,
 * so a Game's eager bundle does not carry them.
 *
 * Internal module.
 *
 * @module
 */

export { findMetaProblems } from "./input_recording.ts";
export { InputRecorder } from "./recorder.ts";
export { createReplayer } from "./replayer.ts";
