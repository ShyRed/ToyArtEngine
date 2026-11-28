# @toyart/procgen

COSMETIC procedural generators that run on the client (often in Web Workers), seeded from critical data.

Status: M03. The Generator contract (PROC-01) and the first two Generators ship; the rest of the
responsibilities below are later milestones. Binding contract:
[m03-runtime-api.md §5](../../docs/architecture/m03-runtime-api.md).

## Generator contract (PROC-01)

```ts
const pebbleRing = defineGenerator({
  name: "pebbleRing", // camelCase, unique per registry
  version: 1, // Generator Version: bump whenever the output for the same inputs changes
  doc: "Pebble positions on a ring.",
  params: { count: field.integer({ default: 12, min: 3, max: 64 }) },
  run(seed, { count }) {
    const random = new SeededRandom(seed); // the only source of randomness
    return Array.from({ length: count }, () => random.range(0, Math.PI * 2));
  },
});
const game = createGame({ headless: true, generators: [pebbleRing] });
game.generators.run("pebbleRing", deriveSeed(42, "pebbles"), { count: 8 });
```

- A Generator is pure: no `Math.random`, `Date`, `performance.now`, globals or I/O. The same
  `(seed, params, input)` gives the same output within one build.
- `GeneratorRegistry.run` validates the params against the schema (core `field.*`), fills defaults
  and lists every problem in one TAE7902.
- The Plugin `procgen` provides the Resource `generators` (shipped Generators plus
  `createGame({ generators })`).
- Errors: TAE7901 unknown Generator (did-you-mean), TAE7902 invalid definition or params, TAE7903
  duplicate name.

## Shipped Generators

| Generator         | Output                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| `cutoutOutline@1` | Simple CCW polygon (hill, cloud, bush, star, rect), pivot bottom-center; Paper Cutout outlines       |
| `scatterPoints@1` | Jittered-grid points over a rectangle, at least `minDistance` apart, row-major; felt tufts in render |

PROC-12's micro detail is GPU work: its recipes are TSL graphs in `@toyart/render` with their own
versions (`DETAIL_RECIPE_VERSIONS`).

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
