/**
 * The Basis Universal transcoder KTX2 textures use: the engine's own build in
 * `packages/render/vendor/basis/` (Basis Universal v1_60, Emscripten with `-sDYNAMIC_EXECUTION=0`,
 * `deno task basis:build`), not the one three.js ships. three's build creates functions with
 * `new Function`, which the Game server's Content-Security-Policy forbids (no `'unsafe-eval'`).
 *
 * `KTX2Loader` loads `basis_transcoder.js` and `.wasm` by fixed names; a `LoadingManager` URL
 * modifier ({@link basisTranscoderUrl}) sends those two requests to these files instead. The URLs
 * are `new URL(…, import.meta.url)` literals, so Vite emits the files with the build.
 *
 * @module
 */

/** URL of the vendored transcoder's JS glue. */
export const BASIS_TRANSCODER_JS_URL = new URL(
  "../../../vendor/basis/basis_transcoder.js",
  import.meta.url,
).href;

/** URL of the vendored transcoder's WebAssembly module. */
export const BASIS_TRANSCODER_WASM_URL = new URL(
  "../../../vendor/basis/basis_transcoder.wasm",
  import.meta.url,
).href;

/**
 * The `LoadingManager` URL modifier for `KTX2Loader`: its transcoder requests (any URL whose path
 * ends in `basis_transcoder.js` or `basis_transcoder.wasm`) go to the vendored files; every other
 * URL is unchanged.
 */
export function basisTranscoderUrl(url: string): string {
  const path = url.split(/[?#]/, 1)[0];
  if (path.endsWith("/basis_transcoder.js") || path === "basis_transcoder.js") {
    return BASIS_TRANSCODER_JS_URL;
  }
  if (path.endsWith("/basis_transcoder.wasm") || path === "basis_transcoder.wasm") {
    return BASIS_TRANSCODER_WASM_URL;
  }
  return url;
}

/** Patterns of JavaScript that compiles code at run time (`eval`, the `Function` constructor). */
const DYNAMIC_CODE = [
  /\bnew\s+Function\b/g,
  /(?<![\w$.])eval\s*\(/g,
  /[(,]\s*Function\s*[,)]/g, // the constructor passed to a helper, e.g. newFunc(Function, args)
  /\breturn\s+Function\b/g,
  /(?<![\w$.])Function\s*\(/g,
];

/**
 * Where `source` compiles code at run time, as short excerpts (empty when it never does). The
 * build script and a test check the vendored transcoder with it.
 */
export function dynamicCodeSites(source: string): string[] {
  const sites: string[] = [];
  for (const pattern of DYNAMIC_CODE) {
    for (const match of source.matchAll(pattern)) {
      const start = Math.max(0, match.index - 40);
      sites.push(source.slice(start, match.index + match[0].length + 40));
    }
  }
  return sites;
}
