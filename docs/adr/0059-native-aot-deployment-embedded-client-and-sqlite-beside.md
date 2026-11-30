# 0059. Native AOT deployment: embedded client, SQLite library beside the binary

- Status: Accepted
- Date: 2026-11-30

## Context

SRV-22 asks for one self-contained Native AOT binary per platform (`win-x64`, `linux-x64`,
`linux-arm64`) including the built game. `Microsoft.Data.Sqlite` 11.0.0 brings SQLitePCLRaw 3.0.5,
whose native `e_sqlite3` ships as a shared library per RID (`e_sqlite3.dll`, `libe_sqlite3.so`);
static archives exist only for iOS and browser-wasm. Windows Native AOT publishing needs the
Visual Studio C++ workload, and cross-compiling Linux arm64 needs a native toolchain.

## Decision

- **The built client is embedded** in the executable as resources (`toyart-client/…`), served by
  a hand-written embedded file provider; `ToyArt:Client:Directory` can override it with a folder.
- **SQLite ships beside the binary:** a published Game is its executable plus the `e_sqlite3`
  library of its RID in the same folder. "One binary" in the docs means this two-file folder.
- **CI publishes each RID on a native runner** (`windows-latest`, `ubuntu-latest`,
  `ubuntu-24.04-arm`) with warnings as errors, then smoke-tests the result: it must refuse to start
  in Production without a signing key, and with one answer `/healthz`, `/readyz` and the embedded
  `index.html`.

## Consequences

Positive:

- No custom native builds; SQLite updates arrive through the pinned NuGet package.
- Every platform binary is actually started in CI, not only compiled.

Negative:

- Deployments copy two files (plus the database and data folder), not one.
- The client is fixed at build time; serving a newer client needs a new binary or the directory
  override.

## Alternatives considered

- **Statically linking SQLite.** Needs a native build of `e_sqlite3` per RID and toolchain upkeep.
- **Extracting the native library from resources at startup.** Writes executable code to disk at
  runtime; fragile with read-only file systems and antivirus scanners.
- **Shipping the client as a folder.** Easy to update, but the binary alone would not run the
  Game; kept as the `Client:Directory` option.
