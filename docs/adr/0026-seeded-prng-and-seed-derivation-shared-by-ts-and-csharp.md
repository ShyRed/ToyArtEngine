# 0026. Seeded PRNG and seed derivation shared by TS and C#

- Status: Accepted
- Date: 2026-11-27

## Context

Critical Generators run in C# on the server and their output must be reproducible from a Seed forever
([ADR 0017](0017-critical-server-cosmetic-client-generation.md)); Cosmetic Generators and gameplay
Systems run in TS on the client and also need reproducible streams. Tools and tests compare both
sides. A generator built on `Math.random`, `System.Random` or a 64-bit algorithm that needs BigInt in
JS cannot give identical sequences in both languages, and ad hoc seed mixing (`seed + chunkX * 31`)
collides.

## Decision

- **Generator: xoshiro128\*\*.** 128-bit state, only 32-bit xor/shift/rotate and `Math.imul`, so TS needs
  no BigInt and C# uses unchecked `uint` arithmetic. Seeding from a uint32 Seed: `x += 0x9E3779B9`
  four times, each output passed through the murmur3 `fmix32` finalizer (the state is never zero).
- **Derived Seeds:** `deriveSeed(seed, ...parts)` is MurmurHash3_x86_32 over a canonical encoding of
  the parts, with the parent Seed as hash seed. Each part is little-endian 32-bit words: an integer is
  `1, low32, high32` (safe-integer range only, else `TAE1301`); a string is `2, byteLength, UTF-8 bytes
  zero-padded` (lone surrogates throw `TAE1302`). Tags and lengths keep `("ab","c")` apart from
  `("a","bc")` and `1` apart from `"1"`.
- **Engine conventions:** `game.random` = `deriveSeed(seed, "game")`; each System
  `deriveSeed(seed, "system", fullName)`, each Plugin setup `deriveSeed(seed, "plugin", name)`, each
  Level setup `deriveSeed(seed, "level", name)`, so adding one stream never shifts another.
- **Derived helpers** (`float`, `range`, `int`, `chance`, `pick`, `weightedIndex`, `shuffle`, `derive`)
  are specified to the operation so both languages produce the same numbers; Critical Generators use
  only `+ - * /` and `Math.sqrt` on doubles.
- **One versioned vector file.** `packages/core/src/random/random_vectors.v1.json` is asserted by
  `deno test` and `dotnet test` (the C# test project links the file). The v1 file is only extended,
  never edited; a changed algorithm needs a `.v2.json` and a new ADR.

## Consequences

- Positive: bit-identical streams in TS and C#, cheap per-Chunk/per-System derivation, Saves can store
  the four state words; drift between the ports is caught by CI on both sides.
- Negative: xoshiro128\*\* is not cryptographically secure (never use it for secrets or tokens); the
  algorithm and encoding are frozen for v1, so improvements cost a new vector file and a migration.

## Alternatives considered

- **PCG32 or SplitMix64.** Excellent quality, but 64-bit multiplies need BigInt in TS (slow, allocates).
- **Mulberry32.** Tiny and fast, but a 32-bit state is too small for long streams and many derivations.
- **Platform generators** (`Math.random`, `System.Random`). Not seedable or not identical across runtimes.
