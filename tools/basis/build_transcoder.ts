/**
 * Builds the Basis Universal transcoder that render's KTX2 textures use, without runtime code
 * generation (`deno task basis:build -- --source <basis_universal checkout> --emsdk <emsdk dir>`).
 *
 * three.js ships an Emscripten build whose embind glue creates functions with `new Function`,
 * which the Game server's Content-Security-Policy (`script-src 'self' 'wasm-unsafe-eval'`) forbids.
 * This script compiles the same sources with the same options as upstream's
 * `webgl/transcoder/CMakeLists.txt`, plus `-sDYNAMIC_EXECUTION=0`, into
 * `packages/render/vendor/basis/`, and fails when the output still contains dynamic code
 * ({@link dynamicCodeSites}). Only maintainers who update the transcoder run it; the output is
 * committed, so CI and Games never need Emscripten.
 *
 * @module
 */

import { dynamicCodeSites } from "../../packages/render/src/backend/assets/basis_transcoder_files.ts";

/** The Basis Universal release the vendored transcoder is built from. */
export const BASIS_UNIVERSAL_TAG = "v1_60";
/** The Emscripten release the vendored transcoder is built with. */
export const EMSCRIPTEN_VERSION = "6.0.12";

const OUTPUT = new URL("../../packages/render/vendor/basis/", import.meta.url);

/** Upstream's compile definitions (webgl/transcoder/CMakeLists.txt, KTX2 with Zstandard). */
const DEFINES = [
  "NDEBUG",
  "BASISD_SUPPORT_UASTC_HDR=1",
  "BASISD_SUPPORT_UASTC=1",
  "BASISD_SUPPORT_BC7=1",
  "BASISD_SUPPORT_ATC=0",
  "BASISD_SUPPORT_ASTC_HIGHER_OPAQUE_QUALITY=0",
  "BASISD_SUPPORT_PVRTC2=0",
  "BASISD_SUPPORT_FXT1=0",
  "BASISD_SUPPORT_ETC2_EAC_RG11=0",
  "BASISU_SUPPORT_ENCODING=0",
  "BASISD_ENABLE_DEBUG_FLAGS=1",
  "BASISD_SUPPORT_KTX2=1",
  "BASISD_SUPPORT_KTX2_ZSTD=1",
];

/** Upstream's link options, plus no runtime code generation and the Module options KTX2Loader uses. */
const LINK_OPTIONS = [
  "--bind",
  "-sALLOW_MEMORY_GROWTH=1",
  "-sMALLOC=emmalloc",
  "-sMODULARIZE=1",
  "-sEXPORT_NAME=BASIS",
  "-sASSERTIONS=0",
  "-sDYNAMIC_EXECUTION=0",
  // The two Module options KTX2Loader's worker passes (`BASIS({ wasmBinary, onRuntimeInitialized })`);
  // newer Emscripten releases no longer accept `wasmBinary` by default.
  "-sINCOMING_MODULE_JS_API=wasmBinary,onRuntimeInitialized",
  // Only browser pages and workers run it (no Node.js code paths).
  "-sENVIRONMENT=web,worker",
  // basis_wrappers.cpp reads `Module.HEAP8`; newer Emscripten releases no longer export it by default.
  "-sEXPORTED_RUNTIME_METHODS=HEAP8",
];

function option(name: string): string {
  const index = Deno.args.indexOf(name);
  const value = index < 0 ? undefined : Deno.args[index + 1];
  if (value === undefined) {
    throw new Error(
      `missing ${name}. Usage: deno task basis:build -- --source <basis_universal ${BASIS_UNIVERSAL_TAG} checkout> --emsdk <emsdk ${EMSCRIPTEN_VERSION} dir>`,
    );
  }
  return value.replaceAll("\\", "/").replace(/\/$/, "");
}

async function run(command: string, args: string[]): Promise<string> {
  const output = await new Deno.Command(command, { args, stdout: "piped", stderr: "piped" })
    .output();
  const text = new TextDecoder().decode(output.stdout) + new TextDecoder().decode(output.stderr);
  if (!output.success) throw new Error(`${command} ${args.join(" ")} failed:\n${text}`);
  return text;
}

if (import.meta.main) {
  const source = option("--source");
  const emscripten = `${option("--emsdk")}/upstream/emscripten`;
  const exe = Deno.build.os === "windows" ? ".exe" : "";
  const tag = (await run("git", ["-C", source, "describe", "--tags", "--exact-match"])).trim();
  if (tag !== BASIS_UNIVERSAL_TAG) {
    throw new Error(`${source} is at ${tag}; check out ${BASIS_UNIVERSAL_TAG}`);
  }
  const version = await run(`${emscripten}/emcc${exe}`, ["--version"]);
  if (!version.includes(` ${EMSCRIPTEN_VERSION} `)) {
    throw new Error(`expected Emscripten ${EMSCRIPTEN_VERSION}, got:\n${version}`);
  }
  const work = await Deno.makeTempDir({ prefix: "toyart-basis-" });
  const defines = DEFINES.map((define) => `-D${define}`);
  const common = ["-O3", "-fno-strict-aliasing", ...defines];
  await run(`${emscripten}/emcc${exe}`, [
    ...common,
    "-c",
    `${source}/zstd/zstddeclib.c`,
    "-o",
    `${work}/zstddeclib.o`,
  ]);
  const outDir = decodeURIComponent(OUTPUT.pathname).replace(/^\/([A-Za-z]:)/, "$1");
  await Deno.mkdir(outDir, { recursive: true });
  await run(`${emscripten}/em++${exe}`, [
    ...common,
    "-std=c++17",
    `-I${source}/transcoder`,
    `${source}/transcoder/basisu_transcoder.cpp`,
    `${source}/webgl/transcoder/basis_wrappers.cpp`,
    `${work}/zstddeclib.o`,
    ...LINK_OPTIONS,
    "-o",
    `${outDir}/basis_transcoder.js`,
  ]);
  await Deno.remove(work, { recursive: true });
  const js = await Deno.readTextFile(new URL("basis_transcoder.js", OUTPUT));
  const sites = dynamicCodeSites(js);
  if (sites.length > 0) {
    throw new Error(`the transcoder still generates code at run time:\n${sites.join("\n")}`);
  }
  console.log(
    `Built ${outDir}basis_transcoder.{js,wasm} (Basis ${tag}, Emscripten ${EMSCRIPTEN_VERSION})`,
  );
}
