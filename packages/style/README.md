# @toyart/style

The one shared "toy art" style system. A Style Preset is plain, JSON-serializable data that
describes the whole look: palette, lighting, shading, material families, outline and rim, post
effects, camera, animation feel, living props, VFX, audio feel and UI tokens. Other packages read
the resolved preset and apply it; nothing else hard-codes look values.

M01 ships the `"diorama"` preset (top-down toy world). `"storybook"` (side-scrolling platformer)
arrives with STY-03 in M03.

The binding API contract is [docs/architecture/m01-runtime-api.md §4](../../docs/architecture/m01-runtime-api.md#4-toyartstyle-sty-01-model-diorama-values-needed-by-ren-08ren-10).
The art direction lives in [docs/art-style/](../../docs/art-style/).

## Usage

Game code passes the style to `createGame` and reads it through the `style` Resource:

```ts
import { createGame } from "@toyart/engine";

const game = createGame({
  container: "#game",
  style: "diorama",
  styleOverrides: [{ post: { grain: 0 }, palette: { slots: { "felt-grass": "#70B050" } } }],
});

// In a System or setup code:
const style = world.resource("style");
style.preset.camera.fovDeg; // 22
style.set("diorama", [{
  shading: { mode: "toon", bands: { thresholds: [0.5], values: [0.6, 1], softness: 0.03 } },
}]);
style.version; // bumped by every set
```

Package-level helpers:

| Export                | What it does                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------- |
| `dioramaPreset`       | The complete, deeply frozen Diorama preset.                                                                 |
| `getStylePreset(id)`  | The shipped preset with this id; unknown ids throw `TAE4003` with a did-you-mean hint.                      |
| `resolveStyle(b, o)`  | Base preset plus overrides, in order. Objects and palette slots merge; arrays are replaced. Validated.      |
| `validateStylePreset` | Checks every field, range and cross-field rule; throws `TAE4001` listing every problem.                     |
| `resolveColor(s, c)`  | Palette slot id to `#RRGGBB`; a hex passes through; unknown slots throw `TAE4002` with a did-you-mean hint. |
| `stylePresetFields`   | The preset schema in core `field.*` terms (validation now, the editor inspector later).                     |
| `createStylePlugin`   | Plugin `"style"` with the `style` Resource (`StyleState`). The engine registers it for you.                 |
| `MATERIAL_FAMILIES`   | Every material family id in documentation order.                                                            |

## Rules

- **Schema and type stay identical.** `style_preset_schema.ts` asserts at compile time that
  `FieldsData<typeof stylePresetFields>` equals `StylePreset` exactly. Change both together.
- **Validation reports everything at once.** Besides the schema: toon shading needs bands (2 to 5
  bands, one threshold fewer than values, ascending), `camera.near < camera.far`, palette slot ids
  are kebab-case, every palette has the gameplay slots `hero-primary`, `hero-accent`,
  `collectible`, `hazard`, `hazard-stripe` and `cream`, and `vfx.palette` names existing slots.
- **Overrides.** A `post.dof` override that names another `mode` replaces the whole union value.
  Unknown keys are kept, so validation reports a typo with a did-you-mean hint. A palette id string
  (`palette: "storybook/twilight"`) throws `TAE4004` until STY-04.
- **Presets are immutable.** `dioramaPreset` and `style.preset` are deeply frozen. Derive variants
  with `resolveStyle` or `style.set`, never by mutation.
- **Diorama values** come from `docs/art-style/diorama.md`, then `principles.md`. Values neither
  document gives are neutral and marked `TODO(STY-02)`. `diorama_test.ts` reads the palette and UI
  color tables from `diorama.md`, so the preset cannot drift from the doc.

## Must NOT

- Create three.js objects, shaders or Web Audio nodes; `render`, `animation` and `audio` consume
  the data.
- Import any `@toyart/*` package other than `@toyart/core`.
- Contain game-specific values; games override presets with `styleOverrides` or their own presets.

## Dependencies

- `@toyart/core`

## Tests

`deno test --allow-read packages/style/` (the Diorama test reads `docs/art-style/diorama.md`).
