# ToyArtEngine Art Style ("Toy Art")

ToyArtEngine games look like **handmade toys and miniatures brought to life**. Every object should read as something you
could pick up: painted vinyl figures, soft clay, flocked felt, lacquered wood, glazed ceramic, fabric, paper and
cardboard. Forms are rounded and chunky, palettes are saturated but harmonious, light is soft and warm, shadows are
cool and colored (never black), and motion is snappy and bouncy. Audio matches: acoustic toy instruments, plinks, pops,
boings and felt thumps. The style is never photoreal and never gritty.

## One style system, two presets

There is **one** shared style system (lighting, materials, outlines/rim, post effects, animation feel, audio feel,
UI tokens). It ships with **two presets**. Both are plain data (`StylePreset`, see [style-system.md](style-system.md)),
so games can pick one, mix them, or override single values.

| Preset      | Game type                          | Camera                                         | Shading                                             | Signature effects                                                                                   |
| ----------- | ---------------------------------- | ---------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `diorama`   | Top-down / three-quarter adventure | High pitch (~52°), narrow FOV (~22°), far away | Soft wrapped lighting, satin materials              | Tilt-shift depth of field, vignette, felt ground, gel water                                         |
| `storybook` | Side-scrolling 2.5D platformer     | Side view, narrow FOV (~20°), look-ahead       | 3-band toon ramp, bright rim, no character outlines | Parallax layers, paper-craft far layers, beat-synced living props with faces, world transformations |

Both presets share the principles in [principles.md](principles.md). A preset only changes **values**, never the
underlying rules (for example: both use colored shadows; Diorama tints them violet-blue at 45 %, Storybook at 55 %).

## How to use these docs

| File                                         | Read it when you…                                                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| [principles.md](principles.md)               | need the shared rules: shapes, color, lighting rig, material families, outlines, post, animation, VFX, UI, do's and don'ts |
| [diorama.md](diorama.md)                     | build or tune a top-down / three-quarter Level                                                                             |
| [storybook.md](storybook.md)                 | build or tune a side-scrolling Level, parallax, living props, transformation events                                        |
| [audio-style.md](audio-style.md)             | write music, design SFX presets, set up adaptive music or the mix                                                          |
| [asset-authoring.md](asset-authoring.md)     | import a glTF/texture/audio file, write a procedural recipe, or prompt an AI to make assets                                |
| [style-system.md](style-system.md)           | implement or use the style in code: `StylePreset` shape, package ownership, blending, quality                              |
| [look-targets.md](look-targets.md)           | build a showcase scene or judge whether a Level looks finished: the four Look Targets and what makes a scene read as done  |
| [../procedural-art.md](../procedural-art.md) | use the M21 procedural art in a Game: Lighting Moods, environment light, Texture Bakes, grass, Impostors, Toy Figures      |

## Conventions used in every file

| Topic        | Convention                                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Units        | 1 world unit = 1 meter. Y is up. glTF conventions (+Y up, characters face +Z).                                            |
| Colors       | sRGB hex (`#RRGGBB`). Color math (blending, hue shifts) happens in **OKLab / OKLCH**, never in raw sRGB.                  |
| Color slots  | Content references kebab-case palette slot ids (`felt-grass`, `hero-primary`), never raw hex.                             |
| Lightness    | "L" and "ΔL" always mean OKLCH lightness (0–1). UI contrast ratios are WCAG 2.2 ratios.                                   |
| Light angles | `elevationDeg` above the horizon; `azimuthDeg` from the camera's backward direction, positive toward the camera's left.   |
| Angles       | Degrees in docs and in data fields whose name ends in `Deg`. Code converts to radians internally.                         |
| Light units  | three.js `WebGPURenderer` defaults (physically based light intensities), tone mapping `NeutralToneMapping`, exposure 1.0. |
| Times        | Milliseconds (`ms`) or seconds (`s`); frame counts assume 60 fps.                                                         |
| Screen sizes | Pixels at a 1080 px tall reference viewport; scale linearly with the real viewport height.                                |
| "Default"    | Every number is a tunable starting default, not a hard rule. Ranges show the safe tuning window.                          |

## Quick checklist (run this on every Level, Asset or Recipe)

Machines check what they can first: `checkStylePreset` (items 4–7 for every palette), the Reference Level tests
(items 2, 3, 6, 9), the Material Family tests (item 8) and the visual regression pixel probes (items 4 and 6). The
[automation table](../architecture/m03-runtime-api.md#161-exit-criteria--tests) lists which test covers which item;
a human review then judges the rest, recorded row by row as in the
[M03 art-style review](../roadmap/m03-style-system.md#art-style-review).

1. **Pick-up test:** does every object look like a physical toy made of one of the [material families](principles.md#5-material-families)?
2. **No sharp edges:** every visible edge has a bevel of at least 4 % of the object's smallest dimension (min 1 cm).
3. **Silhouette test:** filled black, is every character and interactive object recognizable at 64 px tall?
4. **No pure black, no pure white:** darkest value OKLCH L ≥ 0.22, regular albedo L ≤ 0.97, "white" slots (foam,
   clouds, UI panels) ≤ 0.99; `#FFFFFF` only for lights, rim, specular and sparkles.
5. **Colored shadows:** shadows and AO are tinted toward the preset's shadow hue, and never darker than 55 % of the lit value.
6. **Readable without hue:** player, collectibles and hazards differ from what is behind them by OKLCH ΔL ≥ 0.15 (or
   carry a mandatory outline) and have a shape + motion signature; hazards are dark and striped, collectibles gold and
   spinning ([principles §3.5](principles.md#35-gameplay-readability-and-color-vision-safety)).
7. **Gradient on surfaces:** large surfaces are slightly lighter on top and darker toward the bottom (+0.06 / −0.10 OKLCH L).
8. **Micro detail, not realism:** surface detail is speckle, fuzz, soft grain or fine bumps — no photo textures, no grime.
9. **Bouncy motion:** anything that moves has anticipation, overshoot or squash & stretch; idle props breathe or sway.
10. **Toy sounds:** SFX come from the toy palette (plink, pop, boing, thump, clack, rustle); music uses acoustic toy timbres.
11. **HTML UI:** UI is HTML/CSS with rounded, chunky, tactile tokens from the preset — never drawn into the canvas.
12. **No references:** never describe the look by naming an existing commercial game, franchise or character. Use the
    neutral vocabulary in these docs.
