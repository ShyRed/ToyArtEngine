# @toyart/procgen

COSMETIC procedural generators that run on the client (often in Web Workers), seeded from critical data.

Status: stub. No engine features yet; the placeholder export is `procgenInfo`.

## Responsibilities

- Building blocks and meshes: kit pieces, rocks, plants and houses via simple grammars.
- Procedural textures and materials.
- sfxr-style SFX synth with toy presets (plinks, boings, felt thumps).
- Pattern-based generative music sequencer with style rules and adaptive layers.
- Seeded RNG helpers; output does not need to be bit-identical across clients.

## Must NOT

- Implement CRITICAL generators (terrain collision, layouts, nav data, spawns, loot). Those are C# on the server; clients never regenerate critical data.
- Touch the DOM or three.js scene graph directly, so generators can run in Web Workers.

## Dependencies

- `@toyart/core`
