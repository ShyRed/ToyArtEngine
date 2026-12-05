/**
 * Where the bundled `toy-synth` processor lives (M14 contract §9.5). The `new URL(<literal>,
 * import.meta.url)` form lets Vite emit the file as a hashed asset (as for the Basis transcoder,
 * ADR 0067), so the Content-Security-Policy needs no `blob:`.
 *
 * @module
 */

/** URL of `packages/audio/worklet/toy-synth-processor.js` for `audioWorklet.addModule`. */
export const TOY_SYNTH_PROCESSOR_URL =
  new URL("../../worklet/toy-synth-processor.js", import.meta.url).href;
