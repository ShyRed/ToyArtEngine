/**
 * The vendored Basis transcoder (`packages/render/vendor/basis/`) compiles no code at run time, so
 * KTX2 textures load under the Game server's Content-Security-Policy; `KTX2Loader`'s transcoder
 * requests are sent to it, every other URL is left alone.
 */

import { assert, assertEquals, assertGreater } from "@std/assert";
import {
  BASIS_TRANSCODER_JS_URL,
  BASIS_TRANSCODER_WASM_URL,
  basisTranscoderUrl,
  dynamicCodeSites,
} from "./basis_transcoder_files.ts";

Deno.test("the vendored transcoder exists and compiles no code at run time", async () => {
  const js = await Deno.readTextFile(new URL(BASIS_TRANSCODER_JS_URL));
  assertEquals(dynamicCodeSites(js), []);
  assert(js.startsWith("var BASIS="), "the MODULARIZE factory KTX2Loader's worker calls");
  const wasm = await Deno.readFile(new URL(BASIS_TRANSCODER_WASM_URL));
  assertEquals([...wasm.subarray(0, 4)], [0, 0x61, 0x73, 0x6d], "a WebAssembly module");
  assertGreater(wasm.byteLength, 100_000);
});

Deno.test("dynamicCodeSites finds eval and every use of the Function constructor", () => {
  assertEquals(dynamicCodeSites("var f = (a) => a + 1; obj.eval(x); myFunction(1);"), []);
  for (
    const code of [
      'new Function("a", "return a")',
      "eval(text)",
      "var f = newFunc(Function, args)",
      'return function(){return Function}()("return this")()',
      'Function("return this")()',
    ]
  ) {
    assertGreater(dynamicCodeSites(code).length, 0, code);
  }
});

Deno.test("basisTranscoderUrl sends only the transcoder's two files to the vendored build", () => {
  assertEquals(basisTranscoderUrl("basis_transcoder.js"), BASIS_TRANSCODER_JS_URL);
  assertEquals(
    basisTranscoderUrl(
      "http://localhost:5173/node_modules/three/libs/basis/basis_transcoder.wasm?v=1",
    ),
    BASIS_TRANSCODER_WASM_URL,
  );
  assertEquals(basisTranscoderUrl("/content/imported/rug.ktx2"), "/content/imported/rug.ktx2");
  assertEquals(basisTranscoderUrl("/my_basis_transcoder.js"), "/my_basis_transcoder.js");
});
