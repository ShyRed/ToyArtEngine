# Look Targets

A **Look Target** is a written, measurable description of one finished scene: how its light, haze,
materials, shapes, camera and density should read. Each one has a sandbox **Look Target Level**
(`apps/sandbox/content/levels/look-*.level.json`, built in [M21](../roadmap/m21-visual-fidelity.md))
that is a visual baseline case (QA-04, QA-21) and part of the Art Review sheet (QA-22). The
showcase games of [M22](../roadmap/m22-ui-and-showcase-polish.md) are built on them.

Look Targets raise the bar above the reference Levels of STY-13. Those check that the rules in
[principles.md](principles.md) hold, while Look Targets check that a whole scene looks finished:
dense, lit with depth, and detailed up close without photo textures.

## Rules for every Look Target

- **Neutral words only.** Describe a look by light, colour, material, shape and camera, never by
  naming a game, franchise, studio or character ([README checklist item 12](README.md)). No
  third-party screenshots go into this repository. Reference boards stay private to the people
  reviewing art, and the repository's visual references are our own renders.
- **Procedural first.** Everything in a Look Target Level comes from Generators, Recipes, Kit
  Pieces, Texture Bakes (PROC-33) and Toy Figures (PROC-35). It has no imported GLB or texture except
  the shared toy set. The download cost of a Look Target is its Level JSON and Recipes.
- **Readable at every Quality.** At `low` (WebGL2, 30 fps) a Look Target keeps its palette, its
  silhouettes, its Lighting Mood, its baked surface detail and its composition. It loses density,
  shafts, AO and soft shadows, never its identity. The Art Review sheet shows `low`, `high` and
  `ultra` side by side.
- **Numbers are starting values.** Every number below is a default to tune in M21. The tuned value
  is written back here in the same change, and budgets go to `tools/perf/budgets.json`.

## What makes a scene read as finished

These qualities separate a polished toy scene from a primitive one. Each Look Target names which
ones it leans on.

| Quality             | What it means                                                                                                             | Engine features         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Environment light   | Glossy and satin surfaces reflect a soft sky; nothing is lit by a flat ambient colour alone.                              | REN-33                  |
| Depth by haze       | Distance fades toward a haze colour, so layers separate even without depth of field.                                      | REN-22, REN-34, STY-14  |
| Light you can see   | Shafts through openings and canopy, bloom on the sun and emissives, motes in the light.                                   | REN-34, REN-13, REN-15  |
| Surface detail      | Every large surface has baked detail at two scales (pattern and micro-detail): stitching, grain, ripples, glaze, speckle. | PROC-33, PROC-12        |
| Soft, bevelled form | Every edge is rounded, every rock is a stack of soft blocks, every ledge has a scalloped or rolled lip.                   | PROC-34, PROC-36        |
| Density             | Ground is never bare: grass, flowers, pebbles and props cover it, thinning with distance instead of ending.               | REN-38, REN-39, PROC-11 |
| Grounding           | Everything touches the ground: contact shadow, ground darkening, grass bending around feet.                               | REN-37, REN-38          |
| Characters          | Characters share the toy materials and outlines of the world, have readable faces and move with squash and stretch.       | PROC-35, ANI-16, ANI-02 |

## LT-1 Mushroom Meadow (side view)

A side-scrolling meadow of giant, soft-capped mushrooms in a warm golden backlight. The foreground
is a play strip of rounded ledges and glossy props; behind it, layers of ever larger mushroom
silhouettes dissolve into amber haze.

| Aspect     | Target                                                                                                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preset     | `storybook`, Lighting Mood `golden-backlight`                                                                                                                                                                                                     |
| Camera     | Storybook side rig, FOV 20°, play strip at 30 m (tuned from 18 m: the side rig's distance)                                                                                                                                                        |
| Light      | Key low and behind the scene: elevation 25°, azimuth 155°, warm `#FFD9A0`; strong rim (Storybook back light ≥ 0.8); environment light from a warm sky so caps glow at their edges                                                                 |
| Haze       | Amber haze `#F2C27A`; parallax layers L2–L5 tinted toward it by 25 / 45 / 65 / 80 %; diagonal light shafts from the upper right at `high`, Shaft Cards at `low`                                                                                   |
| Shapes     | Mushroom platforms with scalloped cap rims and white spots; ground ledges whose front face is a wall of rounded, bevelled stone lumps with a rolled grass lip; glossy gourd and pumpkin props with deep lobes                                     |
| Materials  | `vinyl` caps, `glossyPlastic` props with clearcoat, `clay` ground faces with Texture Bake cavity AO, `felt` grass lip                                                                                                                             |
| Density    | Ground lip fringed with grass cards every 5 cm; 2–4 small props per screen width; floating dust motes in the shafts                                                                                                                               |
| Characters | Toy humanoid hero and round-critter enemies at the same scale as the props                                                                                                                                                                        |
| Variant    | Mood `bright-noon`: pale blue sky, white clouds, blocks of padded, quilted fabric with stitched diamond seams (a Texture Bake normal map) and glossy painted-metal pipes. It checks that a second Mood on the same Level still reads as one style |

## LT-2 Forest Glade (third person)

A misty forest clearing around a hollow-trunk house, seen from behind a small hero. Soft
morning light falls through the canopy in visible shafts; a stepping-stone path leads into fog.

| Aspect     | Target                                                                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preset     | `diorama` with the third-person rig, Lighting Mood `misty-morning`                                                                                                                    |
| Camera     | Third-person follow, FOV 50° (the follow rig's fixed FOV; 45° planned), 6 m behind the hero, pitch 15° (`camera.pitchDeg: -5`); no tilt-shift, depth haze instead                     |
| Light      | Key elevation 50°, azimuth 130° (ahead and to the left, so shafts slant toward the viewer), soft warm-white; cool green hemisphere fill; environment light from a pale green-grey sky |
| Haze       | Height fog plus distance haze `#C9D8C0`, trees at 40 m half-faded; light shafts through canopy gaps (god rays at `high`, Shaft Cards at `low`); glowing motes                         |
| Shapes     | Flat, rounded stepping stones with soft rims; mossy stumps and roots as bevelled tubes; a house in a hollow trunk with a round door and hanging lanterns                              |
| Materials  | `clay` stones with Texture Bake speckle and cavity AO, `felt` moss, `wood` bark with baked grain, `emissive` lanterns that bloom                                                      |
| Density    | Grass Field at full budget around the path; ferns and flowers in clumps; Impostor trees beyond 35 m; no bare ground in view                                                           |
| Shadows    | Two cascades (REN-36); grass bends around the hero (REN-38)                                                                                                                           |
| Characters | A toy humanoid hero with a small floating companion light                                                                                                                             |

## LT-3 Toy Village (top-down tilt-shift)

A bright village yard seen from above, sharply in focus around the hero and blurring quickly
toward the top and bottom of the screen, as if it were a miniature on a table.

| Aspect     | Target                                                                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preset     | `diorama`, Lighting Mood `warm-afternoon`                                                                                                                                  |
| Camera     | Diorama rig, pitch 52°, FOV 22°, distance 28 m; tilt-shift band 0.12, blur 9 px at the screen edges                                                                        |
| Light      | Key elevation 55°, azimuth 35°, warm; crisp short shadows; environment light from a clear sky so the glazed roof shows soft highlights                                     |
| Shapes     | Cottages with rounded glazed-tile roofs (grammar buildings), fences of bevelled round posts with end-grain caps, a soft-edged dirt path, tall grass clumps that can be cut |
| Materials  | `ceramic` roof tiles with glaze pooling, `wood` posts, `felt` lawn with a Texture Bake of painted grass strokes, `clay` path                                               |
| Density    | Grass Field patches and tall clumps; flower dots in Palette accent colours; a few small creatures and props per screen                                                     |
| Characters | Toy humanoid hero, round-critter village animals                                                                                                                           |

## LT-4 Desert Diorama (top-down)

A sunny sand basin enclosed by walls of stacked, soft sandstone blocks, with cactus clusters,
bleached bones and fan palms in the blurred foreground.

| Aspect     | Target                                                                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Preset     | `diorama`, Lighting Mood `warm-afternoon` with a hotter grade (temperature +0.19, tuned from +0.15)                                                                                    |
| Camera     | As LT-3, with foreground palm fronds inside the near blur                                                                                                                              |
| Light      | Key elevation 60°, strong; shadows tinted warm violet; high environment light so the sand stays bright without washing out                                                             |
| Shapes     | Rock walls as stacks and tiers of rounded, bevelled blocks (PROC-36 rock stacks and cliff tiers); segmented cacti with flower crowns and soft spikes; sand with long soft wind ripples |
| Materials  | `clay` sandstone with Texture Bake layer lines and cavity AO, `vinyl` cacti, sand with a ripple normal bake, `ceramic` bones                                                           |
| Density    | Sparse on purpose: clusters of cacti and spiky plants, pebbles along the walls, wind streaks in the sand; emptiness has texture, never flat colour                                     |
| Characters | Toy humanoid hero, a round-critter cactus enemy                                                                                                                                        |

## Tuned values (M21)

The Look Target Levels as built and tuned in M21 against `high` and `low` captures (SwiftShader
WebGL2, 960 × 540). Frame numbers are `high` on that backend and stay inside the `desktopHigh`
budget (300 draws, 1.5 M triangles, 128 pipelines).

| Level         | Built from                                                                                                                                                                                                                                                                                                   | `high` frame                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- |
| `lookMeadow`  | `kit.rounded-stone-ledge` Kit Grid 61 × 3 cells; lip Grass Field 60 × 1.2 m, 0.14 m blades, cleared 1.6 m around the three lane mushrooms; L2 mushroom Recipes at z −6; L3–L5 paper cutouts (hills 6 / 15 / 30 m high at z −25 / −80 / −150); parallax tint 25 / 45 / 65 / 80 %; three Shaft Cards and motes | 134 draws, 405 k triangles                     |
| `lookGlade`   | 32 × 32 m Grass Field with the path cleared; 18 stepping stones; hollow-trunk house with two lanterns; 46 trees on a golden-angle spiral (five Impostor species); `look.glade-understory` and `look.glade-clearing`; three Shaft Cards; a 16 m `diorama` Style Zone at weight 0.5                            | 209 draws, 1.33 M triangles (`low`: 81, 243 k) |
| `lookVillage` | 44 × 32 m lawn, three sand paths, three cottages, a picket-fence garden, five fence posts, four soft-edged Grass Field patches (0.2–0.26 m blades), `look.village-garden`, five trees, three critters                                                                                                        | 106 draws, 293 k triangles                     |
| `lookDesert`  | 48 × 36 m sand; eight cliff tiers, five rock stacks, two `look.desert-scatter` Recipes, five wind streaks 0.16 m wide, four foreground fan palms, a cactus critter                                                                                                                                           | 83 draws, 73 k triangles                       |

Impostor species are a Recipe and a seed, and every species costs one Impostor atlas bake. The
Levels therefore reuse two or three seeds per Recipe instead of one seed per instance.

## Showcase mapping

| Showcase                     | Look Target                                | Milestone |
| ---------------------------- | ------------------------------------------ | --------- |
| `toyart-sidescroller`        | LT-1 Mushroom Meadow                       | M22       |
| `toyart-topdown`             | LT-3 Toy Village, with an LT-4 desert area | M22       |
| `toyart-openworld`           | LT-2 Forest Glade                          | M22       |
| Demo (`apps/demo`, playroom) | The rules above at the playroom scale      | M22       |
