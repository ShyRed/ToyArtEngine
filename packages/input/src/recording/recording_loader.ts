/**
 * The one dynamic `import()` of the Input Recording code (M22 contract §2.3): the recorder, the
 * replayer and the recording checks (`recording_code.ts`) stay out of a Game's eager bundle. The
 * input Plugin starts the load when it is created and awaits it in its Plugin `load`, so
 * `game.start()` resolves only once `input.startRecording()`, `input.replay()` and
 * `input.checkReplay()` can run synchronously, as before the split. No eager module imports
 * `recording_code.ts`, `recorder.ts` or `replayer.ts` statically.
 *
 * Internal module.
 *
 * @module
 */

import type * as RecordingCode from "./recording_code.ts";

/** The lazily loaded Input Recording code. */
export type InputRecordingCode = typeof RecordingCode;

let code: InputRecordingCode | null = null;
let loading: Promise<InputRecordingCode> | null = null;

/** Loads the Input Recording code once (later calls share the promise; a failed load is retried). */
export function loadInputRecordingCode(): Promise<InputRecordingCode> {
  loading ??= import("./recording_code.ts").then(
    (module) => (code = module),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

/** The Input Recording code once loaded, else null. */
export function loadedInputRecordingCode(): InputRecordingCode | null {
  return code;
}
