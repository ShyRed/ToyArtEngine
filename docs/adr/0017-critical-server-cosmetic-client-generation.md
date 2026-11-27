# 0017. Critical generation in C# on the server, cosmetic generation in TS on the client

- Status: Accepted
- Date: 2026-11-27

## Context

Procedural content is central (meshes, Kit Pieces, terrain, textures, SFX, music). Some output decides
gameplay (collision, layouts, loot); some is only visual or audible. Making all generation bit-identical
across browsers (floating-point, `Math` functions, library versions) is fragile, and clients regenerating
gameplay data invites cheating and desync.

## Decision

- **Critical Generators** are written in **C#**, run **only on the server**, are **seeded, versioned and
  deterministic**, and send their compact output (**Critical Data**, typed in `protocol/schema.ts`) to
  clients. Examples: terrain heights and collision, level/dungeon layout, walkable/nav data, spawn points,
  resources/loot, gameplay objects. **Clients never regenerate Critical Data.**
- **Cosmetic Generators** are written in **TS**, run on the **client** (in Web Workers where heavy), are
  seeded from Critical Data, and **need not be bit-identical** across clients. Examples: grass, decor
  scatter, texture detail, rock/tree mesh variations, particles, ambient sound, music variation.
- Critical Data per Chunk is cached in SQLite keyed by `(world, chunk, generator, generatorVersion, seed)`;
  Edit Layers are applied on top. Bumping a **Generator Version** invalidates its cache entries.
- Build priority: (1) building blocks/meshes (Kit Pieces, terrain, rocks/plants/houses via simple
  grammars) with procedural textures/materials; (2) procedural SFX (sfxr-style synth with toy presets:
  plinks, boings, felt thumps); (3) procedural music (pattern-based generative sequencer with style rules
  and adaptive layers).

## Consequences

Positive:

- Gameplay data is authoritative, cheat-resistant and identical for all players by construction.
- Cosmetic code can use any fast, approximate math and evolve freely.
- Critical generation cost is paid once per Chunk per version, then served from cache.

Negative:

- Two languages for generators; a generator that becomes critical must be ported to C#.
- First visit to an ungenerated Chunk waits for the server (mitigated by pre-generating outer rings).
- Developers must classify each generator; the rule of thumb is "if it can block, hurt, reward or be
  saved, it is critical".

## Alternatives considered

- **TS-only deterministic procgen on every client.** One language, but bit-exact determinism across JS
  engines is fragile and clients could alter gameplay data.
- **Everything generated on the server.** Simple authority, but heavy bandwidth for purely visual detail.
- **Shared WASM generator module on both sides.** Deterministic, but a third language/toolchain and
  harder to read and debug.
