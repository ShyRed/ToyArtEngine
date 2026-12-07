# Accessibility

How a Game built on ToyArtEngine stays playable for Players with low vision, colour vision
deficiencies, motion or flash sensitivity and limited motor control, and what a Game Developer
gets for free. The binding API is [the M18 contract](architecture/m18-runtime-api.md) (§3, §13,
§14); ADR 0121 records the design.

Every accessibility setting is a field of the Local Settings (settings format 4), changed by the
Player on the Accessibility tab of the default settings Screen or by the Game through
`game.settings.update`. Each field takes effect at once; nothing needs a restart.

## Settings and what they change

| Setting                       | Field                                  | Effect                                                                                                                                                                  |
| ----------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text size (100–200 %)         | `accessibility.textScale`              | `ui.theme.textScale` writes `--toy-text-scale`; every engine text size, button and row height scales, Screens reflow (flex-wrap, wider panels) instead of clipping text |
| Colour vision                 | `accessibility.colorVision`            | Pushes the Style Layer `colorVision.<mode>` (priority 1000) over the Signal Slots and switches the Player Colours; the layer data loads on first use                    |
| High contrast                 | `accessibility.highContrast`           | `ui.theme.highContrast`: opaque panels, text at 7:1, borders ≥ 3 px, a 4 px focus ring, no soft shadows; gameplay outlines twice as wide and fully opaque               |
| Reduce flashing               | `accessibility.reduceFlashing`         | Screen flashes and bloom at half strength (`renderer.accessibility`)                                                                                                    |
| Reduce motion                 | `accessibility.reduceMotion`           | The `reduceMotion` Style Layer (motion × 0.5, no shake or roll) plus half the depth-of-field blur and half the camera follow lag                                        |
| Hold to toggle                | `accessibility.holdToToggle`           | `input.toggleMode`: the Game's `input.toggleActions` latch on a press instead of needing a held button (the row shows only when the Game names such Actions)            |
| Game speed (50–100 %)         | `accessibility.gameSpeed`              | `time.assistScale` while offline; always 1 in a Room, where every Player shares one clock (the row is disabled online, TAE9049 at info)                                 |
| Jump assist                   | `accessibility.jumpAssist`             | `physics.assists`: coyote time × 2 and jump buffer × 1.5 for Character Controllers driven by Player input                                                               |
| Aim assist                    | `accessibility.aimAssist`              | `game.targetAssist.alwaysOn`: target assist on every device, not only touch                                                                                             |
| Camera shake, subtitles, etc. | `accessibility.*` (M05, M14, M16 rows) | Unchanged since M16: see [audio.md](audio.md) for captions and Sound Cue Indicators                                                                                     |

Assists never change shared gameplay state online (contract invariant I3): Jump Assist and Aim
Assist change only the local Player's own simulation and intents, which the server validates like
any input.

## Gameplay never relies on colour alone

Every colour that carries a meaning is a **Signal Slot** (`SIGNAL_SLOTS` in `@toyart/style`):
five palette slots, five UI Theme colours and the four Player Colours. A Colour Vision Mode
changes only these, and `checkStylePreset` simulates protanopia, deuteranopia and tritanopia
(Machado 2009) to keep every pair of signal slots at OKLab ΔE ≥ 0.10 and each palette signal
slot at ΔE ≥ 0.08 from the ground slots (TAE4014 otherwise).

Each Signal Slot also has a cue that is not colour. The table below is the list
`signal_cues_test.ts` keeps in sync with `SIGNAL_SLOTS`: a new Signal Slot fails the test until
it gets a row with a cue.

| Signal Slot     | Meaning                         | Non-colour cue                                                                      |
| --------------- | ------------------------------- | ----------------------------------------------------------------------------------- |
| `hero-primary`  | the Player Character            | its silhouette and the gameplay outline (wider and opaque in High contrast)         |
| `hero-accent`   | details on the Player Character | part of the Player Character's silhouette; never used alone to mark state           |
| `collectible`   | pickups                         | collectibles keep their own shapes (coins, stars, keys) and their idle bob and spin |
| `hazard`        | danger                          | hazards carry the `hazard-stripe` pattern and the hazard outline                    |
| `hazard-stripe` | the stripe on hazards           | the alternating stripe pattern itself, readable as bands of different lightness     |
| `success`       | a success toast or state        | toasts show the ✓ icon beside their text                                            |
| `warning`       | a warning toast or state        | toasts show the ! icon beside their text                                            |
| `danger`        | an error toast or state         | toasts show the × icon beside their text                                            |
| `primary`       | the main button or selection    | button labels and the focus ring (4 px in High contrast)                            |
| `secondary`     | secondary emphasis              | button labels and position; never the only difference between two choices           |
| `player-1`      | Local Player 1                  | HUD badges read "P1"; off-screen arrows show "1"                                    |
| `player-2`      | Local Player 2                  | HUD badges read "P2"; off-screen arrows show "2"                                    |
| `player-3`      | Local Player 3                  | HUD badges read "P3"; off-screen arrows show "3"                                    |
| `player-4`      | Local Player 4                  | HUD badges read "P4"; off-screen arrows show "4"                                    |

A Game that adds its own colour-coded signals should follow the same rule: give each one a shape,
icon, pattern or text, and check its own Style Presets with `checkStylePreset` (the
`colorVision` items of its report).

## Text size and reflow

Text sizes in the engine CSS are `calc(<size> * var(--toy-text-scale))`. Screens wrap rows
instead of truncating them, and panels grow up to 40 rem before they scroll. A Game's own HUD
should use the same variable, or rem sizes inside the Overlay, to follow the setting.

## Touch controls

Touch Controls are styled by the touch style sheet of `@toyart/ui` (`mountTouchCss`; classes
`.toy-touch`, `.toy-touch-stick`, `.toy-touch-knob`, `.toy-touch-button`, `.toy-touch-zone`),
positioned inside
the safe area and drawn in UI Theme colours, so High contrast and Colour vision apply to them
too. The Controls tab shows Mirror, Size (75–150 %) and Opacity (20–100 %) while Touch Controls
are on screen; see [mobile.md](mobile.md).
