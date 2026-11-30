# Basis Universal transcoder (vendored build)

`basis_transcoder.js` and `basis_transcoder.wasm` are the Basis Universal transcoder that
`KTX2Loader` runs in its workers to decode KTX2 textures. They replace the copy three.js ships
(`three/examples/jsm/libs/basis/`), which is the same transcoder built so that its JavaScript glue
creates functions with `new Function` at run time. The Game server's Content-Security-Policy
(`script-src 'self' 'wasm-unsafe-eval'`) forbids that, and the engine does not add
`'unsafe-eval'` to it.

| What        | Value                                                                                   |
| ----------- | --------------------------------------------------------------------------------------- |
| Source      | [BinomialLLC/basis_universal](https://github.com/BinomialLLC/basis_universal), tag `v1_60` |
| Compiler    | Emscripten 6.0.12                                                                       |
| Options     | upstream's `webgl/transcoder/CMakeLists.txt` (KTX2 with Zstandard) plus `-sDYNAMIC_EXECUTION=0` |
| Build       | `deno task basis:build -- --source <basis_universal checkout> --emsdk <emsdk dir>`          |
| Licenses    | Basis Universal: Apache 2.0 (`LICENSE`); Zstandard decoder: BSD (`LICENSE.zstd`)        |

`render` points `KTX2Loader` at these files (`src/backend/assets/basis_transcoder_files.ts`), and a
test checks that the JS glue contains no runtime code generation. The files are committed, so CI
and Games never need Emscripten; only a transcoder update rebuilds them. Never edit them by hand.
