/**
 * The Input Recording format identifiers (M02 contract §9.4, M20 contract §7), apart from the
 * checks in `input_recording.ts`: the Local Player stream replayer (in the lazy `@toyart/input/local`
 * entry) needs only these, so the recording checks stay in the on-demand recording chunk
 * (`recording_loader.ts`, M22 §2.3) instead of a chunk the bundler shares with eager code.
 *
 * @module
 */

/** The `format` value of every Input Recording. */
export const INPUT_RECORDING_FORMAT = "toyart-input-recording" as const;

/** The newest Input Recording format version (older versions migrate on parse). */
export const INPUT_RECORDING_VERSION = 2;
