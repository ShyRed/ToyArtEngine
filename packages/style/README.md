# @toyart/style

The one shared "toy art" style system. A Style Preset is plain, JSON-serializable data that
describes the whole look: palette, lighting, shading, Material Families, outline and rim, post
effects, sky, fog, Parallax Layers, camera, the Animation Feel Profile, living props, VFX, audio feel
and UI tokens. Other packages read the resolved style and apply it; nothing else hard-codes look
values.

Status: M03. Both shipped Style Presets, `"diorama"` (top-down toy world) and `"storybook"`
(side-scrolling platformer), Preset Blends with overrides, Style Transitions, Style Layers, Style
Zones, named palettes and the art-style checks (STY-02 to STY-05, STY-07, STY-09, STY-10).
M18 adds the Colour Vision Layers over the Signal Slots and their check (A11Y-02,
[m18-runtime-api.md §13.2](../../docs/architecture/m18-runtime-api.md#132-colour-vision-a11y-02),
ADR 0121). The layer data is not registered eagerly: the engine's settings applier loads it and
calls `registerColorVisionLayers` the first time a Player picks a mode; the built-in
`reduceMotion` layer is registered in every registry as before. M21 makes Style Presets version 3
with Lighting Moods, environment light, haze in the sky, shafts and per-family Texture Bakes
(STY-14, [m21-runtime-api.md §4](../../docs/architecture/m21-runtime-api.md#4-style-preset-v3-lighting-moods-environment-haze-and-shafts-sty-14),
ADR 0125; see [Lighting Moods](#lighting-moods-m21)).

The binding API contract is [docs/architecture/m03-runtime-api.md §3–§4](../../docs/architecture/m03-runtime-api.md#3-toyartstyle-schema-additions-presets-as-json-palettes)
([M01 §4](../../docs/architecture/m01-runtime-api.md) where M03 does not change it). The art
direction lives in [docs/art-style/](../../docs/art-style/).

## Usage

A Game's style is a `StyleSpec`: a Style Preset id, a full `StylePreset`, or a Preset Blend with
overrides. Game code passes it to `createGame` and changes it through `game.style` (the `style`
Resource):

```ts
import { createGame } from "@toyart/engine";

const game = createGame({
  container: "#game",
  style: { blend: { diorama: 0.7, storybook: 0.3 }, overrides: { post: { grain: 0 } } },
});

game.style.transition("storybook", { durationS: 2 }); // a Style Transition, counted in Ticks
game.style.registry.registerLayer("cave", { lighting: { key: { intensity: 1.2 } } });
const cave = game.style.push("cave", { blendIn: { durationS: 0.8 } }); // a Style Layer
cave.release({ blendOut: { durationS: 0.8 } });
game.style.set({ blend: { storybook: 1 }, overrides: { palette: "storybook/twilight" } });

// A Style Zone: the layer's weight rises as the Entity with styleAnchor moves inside.
game.world.spawn({
  transform: { position: { x: 20, y: 0, z: 0 } },
  styleZone: { shape: "box", size: { x: 16, y: 10, z: 16 }, falloff: 8, style: "cave" },
});
```

`style.preset` still materializes the resolved style as a `StylePreset` (at most once per
`version`); hot paths read `style.vector`, the **Style Vector**.

## How style is resolved

- **Style Vector.** `STYLE_LAYOUT` is generated once from `stylePresetFields`: every numeric field is
  a channel (`scalar`, `angle` in degrees with shortest-path lerp, `color` as three OKLab floats,
  `weight` 0..1 for every render-facing boolean and enum member). Palette Slots live in a parallel
  Palette Vector. Strings (fonts, music style, recipe ids, `vfx.palette`) are discrete
  (ADR 0033).
- **Blending.** A Preset Blend is a normalized weighted mean; static overrides, the running
  transition, Style Layers (by priority) and Style Zones are masked lerps on top. Branch-local
  channels (`post.dof.tiltShift.*`, `post.dof.stage.*`) blend only among contributors that have the
  branch. Discrete fields come from the heaviest contributor.
- **`camera.projection` cannot blend.** A blend, transition, layer or zone that would change it
  throws TAE4012; only `set` changes it.
- **Style Colors.** `rim.color`, grade lift and gain, vignette, sky and fog colors are `StyleColor`s:
  a hex, a Palette Slot id or a palette key (`"horizon"`, `"ink"`). A contribution that changes the
  palette moves the Style Colors below it too.
- **Ticks.** `style.evaluate` runs in `postTick`; transitions and fades count Ticks, so style is
  deterministic and replays. It keeps `previousVector` and `vector`; render interpolates them.
- **Visual Components.** `styleZone`, `styleAnchor` and `styleOverride` are Visual Components (left
  out of the default State Hash).

## Presets and palettes

- `presets/diorama.style.json` and `presets/storybook.style.json` are the source of truth, validated
  at import (TAE4001) and against the generated `schemas/style-preset.schema.json`
  (`deno task codegen` writes it; `codegen:check` fails when it is stale; ADR 0039, location ADR 0049).
- Both presets share their three-quarter `camera.*` numbers and the side-scroller numbers in
  `camera.sideScroller`, so a blend never swings the camera.
- `SHARED_PALETTE_SLOTS` (28 slot ids) are defined by both presets and every shipped palette; content
  that uses only them renders under every blend.
- `SHIPPED_PALETTES`: `"diorama"`, `"storybook/meadow"`, `"storybook/candy"`,
  `"storybook/twilight"`. Register more with `registry.registerPalette`.
- `completeStylePreset(partial)` fills a custom preset from Diorama and validates it;
  `registry.registerPreset` makes it usable in blends.
- The editor saves custom presets as `stylePreset` Data Documents (`data.style-<name>`,
  `stylePresetDocumentFormat`); the engine registers each one under its `preset.id` at start.
- **Audio Feel** (`audio`, STY-11, M14 §13): reverb, bus trims, `musicStyle`, `listener`
  (`"target"` or `"cameraPlane"`), `stereoWidth` (0..1), `sfx.pitchSemitones` (−12..12) and
  `sfx.roles`, one Sound Reference (`sfx.*` or `audio.*`) per `SFX_ROLES` entry, played as
  `feel.<role>` (guide: `docs/audio.md`). Numbers blend; `listener`, `musicStyle` and `sfx.roles`
  follow the dominant preset.
  Style Preset `version` 2 and `stylePreset` format 2 added these; saved format 1 documents migrate
  with the Diorama values (fixture `testdata/stylepreset_v1.stylepreset.json`).

## Lighting Moods (M21)

Style Preset `version` 3 (`stylePreset` format 3) adds:

- `mood` (the active Mood id) and `moods` (named `LightingMood`s): partial overrides of the
  `MOOD_SECTIONS` only (`lighting`, `sky`, `fog`, `shafts`, `post.grade`, `post.bloom` and the
  palette keys `sky`, `horizon`, `bounce`, `shadowTint`, `aoTint`). `validateStylePreset` throws
  TAE4015 for a Mood outside them or a `mood` that names no key; `moodProblems` lists them.
  Diorama ships `warm-afternoon` (its own values), `misty-morning` and `bright-noon`; Storybook
  `soft-daylight` (its own values), `golden-backlight` and `bright-noon`. Their numbers are in
  `docs/art-style/diorama.md` and `storybook.md`.
- `lighting.environment` (`EnvironmentLightStyle`: `intensity`, `reflection`, 0–2),
  `fog.skyAmount` (0–1) and `shafts` (`ShaftStyle`: `strength`, `color`, `decay`, `length`,
  `motes`), read by render's environment light and light shafts.
- `materials[family].bake` (`MaterialBakeStyle`: `recipe` from `STYLE_BAKE_RECIPES` or `"none"`,
  `strength`, `normalStrength`, `tileM`) and the optional `materials[family].wear`. The bake recipe
  is discrete (a blend never mixes two recipes, the heaviest contributor wins); the
  strengths blend. `STYLE_BAKE_RECIPES` repeats procgen's `BAKE_RECIPES` (style imports only core;
  `packages/render/src/bake_recipes_sync_test.ts` keeps them equal).

**Resolution.** `expandMood` turns each contributor into the values its Mood stands for before it
blends: a preset is merged with `moods[mood]`; an override that sets `mood` takes the Mood from the
first base preset that defines it (heaviest first, `StyleBase.moodSources`) under its own fields.
So a Style Layer, a Style Zone or a Level override with `{ mood: "misty-morning" }` blends value by
value (colours in OKLab), and `style.preset.mood` (discrete, heaviest contributor; a layer at
weight ≥ 0.5) is only a label. A Mood no base preset defines throws TAE4016 from `resolveStyle`,
`style.push`, `registry.registerLayer` and a Level load; a Style Zone with such a layer is skipped
and warned once per Entity.

**Migration.** `upgradeStylePresetV2` (registered in `STYLE_PRESET_DOCUMENT_MIGRATIONS`; v1 runs
v1 → v2 → v3) adds `mood: "default"`, `moods: { default: {} }`, `shafts.strength` 0,
`lighting.environment` 0 / 0, `fog.skyAmount` 0 and a `none` bake per family
(`STYLE_PRESET_V3_DEFAULTS`), so a migrated preset looks as before (fixture
`testdata/stylepreset_v2.stylepreset.json`). `completeStylePreset` keeps a partial preset's own
`moods` and otherwise takes Diorama's.

## Exports

| Export                                               | What it does                                                                                              |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `dioramaPreset`, `storybookPreset`                   | The shipped presets, deeply frozen, loaded from the JSON assets.                                          |
| `resolveStyleSpec(spec, registry?)`                  | Pure: the materialized `StylePreset` of a `StyleSpec`.                                                    |
| `completeStylePreset(partial)`                       | A full preset from a partial one (missing fields from Diorama), validated.                                |
| `getStylePreset(id)`, `resolveStyle(b, o)`           | M01 helpers: a shipped preset by id (TAE4003); a base plus overrides (palette ids expand to the palette). |
| `validateStylePreset`, `stylePresetFields`           | Schema validation listing every problem (TAE4001); the schema in core `field.*` terms.                    |
| `resolveColor`, `resolveStyleColor`                  | A Palette Slot to `#RRGGBB` (TAE4002); a `StyleColor` (hex, palette key or slot) against a palette.       |
| `createStyleRegistry`                                | Shipped presets and palettes plus `registerPreset`, `registerPalette` and named layers (`registerLayer`). |
| `STYLE_LAYOUT`, `styleChannel(path)`                 | The Style Vector layout and a channel by schema path.                                                     |
| `hexToOklab`, `oklabToHex`, ...                      | OKLab conversions (pure, allocation-free variants for hot paths).                                         |
| `checkStylePreset`, `oklchLightness`                 | Art-style checklist items 4–7 as data (pure; empty = passes), for the preset and every given palette.     |
| `simulateColorVision`                                | Protanopia, deuteranopia and (since M18) tritanopia simulation (Machado 2009), used by checklist item 6.  |
| `READABILITY_BACKGROUNDS`, `..._EXCEPTIONS`          | What is behind the player per preset, and the documented weak spots (storybook.md).                       |
| `MATERIAL_FAMILIES`, `FAMILY_DETAIL_RECIPE`          | The 13 Material Families and each one's fixed Detail Recipe (ADR 0034).                                   |
| `StyleZone`, `StyleAnchor`, `StyleOverrideComponent` | Components `styleZone`, `styleAnchor`, `styleOverride` (visual).                                          |
| `StyleTransitionFinished`                            | Event emitted when a transition or a layer fade ends.                                                     |
| `createStylePlugin`                                  | Plugin `"style"`: the `style` Resource and `style.evaluate`. The engine registers it for you.             |
| `stylePresetDocumentFormat`                          | Since M08: the `stylePreset` Data Document (`data.style-<name>`, editor "Save as Style Preset"; §15.1).   |
| `COLOR_VISION_MODES`, `ColorVisionMode`              | Since M18: `off`, `protanopia`, `deuteranopia`, `tritanopia` (the `accessibility.colorVision` setting).   |
| `SIGNAL_SLOTS`, `SIGNAL_PALETTE_SLOTS`, ...          | Since M18: the Signal Slots (palette, UI and Player Colour groups) and `GROUND_SLOTS`.                    |
| `registerColorVisionLayers`, `colorVisionLayerId`    | Since M18: registers the Style Layers `colorVision.<mode>` (priority `COLOR_VISION_LAYER_PRIORITY` 1000). |
| `colorVisionProblems`, `assertColorVisionSafe`       | Since M18: the colour vision ΔE check of `checkStylePreset` on its own; TAE4014 (`colorVisionError`).     |
| `expandMood`, `MOOD_SECTIONS`, `LightingMood`        | Since M21: a contributor's Mood as concrete values (pure); the sections a Mood may touch; the Mood type.  |
| `EnvironmentLightStyle`, `ShaftStyle`                | Since M21: `lighting.environment` and `shafts` of Style Preset v3.                                        |
| `STYLE_BAKE_RECIPES`, `MaterialBakeStyle`, ...       | Since M21: the Bake Recipes a family may name (`StyleBakeRecipe`) and `materials[family].bake`.           |

## Rules

- **Schema and type stay identical.** The schema files assert at compile time that
  `FieldsData<typeof stylePresetFields>` equals `StylePreset` exactly. Change both together, then
  run `deno task codegen` for the JSON Schema.
- **Validation reports everything at once:** ranges, toon bands, `camera.near < camera.far`,
  kebab-case slot ids, the gameplay slots in every palette, every `StyleColor` resolving against the
  preset's own palette, each family's recipe, `metalness <= 0.3`.
- **Presets are immutable.** Derive variants with overrides, `completeStylePreset` or `style.set`,
  never by mutation.
- **Preset values** come from `docs/art-style/diorama.md` and `storybook.md`, then `principles.md`;
  the preset tests read the palette and UI tables from those files, so data and docs cannot drift.
- **Hot paths allocate nothing:** `style.evaluate` with transitions, 8 layers and zones is a PERF-05
  gate (`deno task test:alloc`).

## Must NOT

- Create three.js objects, shaders or Web Audio nodes; `render`, `animation` and `audio` consume
  the data.
- Import any `@toyart/*` package other than `@toyart/core`.
- Contain game-specific values; games override presets or register their own.

## Dependencies

- `@toyart/core`

## Tests

`deno test --allow-read packages/style/` (the preset tests read `docs/art-style/diorama.md` and
`storybook.md`).
