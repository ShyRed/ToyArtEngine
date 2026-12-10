# Accessibility

How a Game built on ToyArtEngine stays playable for Players with low vision, colour vision
deficiencies, motion or flash sensitivity and limited motor control, and what a Game Developer
gets for free. The binding API is [the M18 contract](architecture/m18-runtime-api.md) (§3, §13,
§14); ADR 0121 records the design. M22 adds the menu repeat settings, the default focus, the focus
ring by input device and UI sounds ([M22 contract](architecture/m22-runtime-api.md) §13–§15); the
tokens, fonts and contrast rules behind them are in [ui-design.md](ui-design.md).

Every accessibility setting is a field of the Local Settings (settings format 5), changed by the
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
| Menu repeat delay (0.25–1 s)  | `accessibility.menuRepeatDelayS`       | How long a held menu direction (arrow key, D-pad, stick) waits before it repeats; default 0.4 s (M22)                                                                   |
| Menu repeat interval          | `accessibility.menuRepeatIntervalS`    | Seconds between repeats while the direction is held, 0.06–0.3 s; default 0.12 s (M22)                                                                                   |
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
| `success`       | a success toast or state        | toasts show the `check-circle` icon beside their text                               |
| `warning`       | a warning toast or state        | toasts show the `alert-triangle` icon beside their text                             |
| `danger`        | an error toast or state         | toasts show the `x-circle` icon beside their text                                   |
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

Text sizes in the engine CSS are `calc(<size> * var(--toy-text-scale))`; since M22 the type scale
tokens `--toy-text-xs` … `--toy-text-xxl` already include it and never go below `--toy-text-min`.
Screens wrap rows instead of truncating them, and panels grow up to 40 rem before they scroll. A
Game's own HUD should use the same tokens, or rem sizes inside the Overlay, to follow the setting.
On a touch device above 150 % text size the HUD widgets switch to their compact variant (icon and
value, no label; see [mobile.md](mobile.md#hud-on-small-screens)). The settings Screen's preview
card shows a HUD counter, a dialogue line and a button in the current text size, readable font,
high contrast and colour vision mode while the Player changes them.

The fonts ship with the engine (Nunito, and Atkinson Hyperlegible Next for the readable-font
setting), so a Player sees the same letterforms without installing anything; fallback faces with
matched metrics keep text from jumping while they load.

## Focus and navigation

Every default Screen can be used with a keyboard only, a gamepad only or touch only.

- **Default focus.** A Screen focuses its default control when it opens (the first menu item, or
  the control a Game names with `defaultFocus`), and when a Screen above it closes it gets back
  the control that had focus, so the Player never has to find the focus again.
- **Focus ring by device.** The Overlay root records the device of the last input
  (`data-toy-input`). While the Player uses a keyboard or a gamepad, the focused control always
  shows the ring (3 px, 4 px in High contrast, in `--toy-color-focus` with at least 3:1); with a
  mouse or touch the ring shows only where the browser marks focus as visible, so a click leaves
  no ring. A Screen opened with a gamepad shows the ring on its default control at once.
- **Focus stays inside the top Screen.** Everything below a modal Screen is `inert`.
- **Menu repeat.** A held direction repeats after the menu repeat delay and then every menu repeat
  interval; Players who press slowly raise the delay so a press does not skip an item.
- **Touch.** Every control is at least `--toy-touch-min` (48 px); the settings values are changed
  by tapping their stepper buttons or dragging their sliders.

## UI sounds

Menus give audible feedback (UI-24): moving focus, confirming, going back and opening or closing a
Screen play short sounds on the `ui` Bus, so the UI volume slider and mute cover them. Moving focus
plays at most one sound per 60 ms while a direction repeats. The sounds are the Style Preset's
Audio Feel roles `uiMove`, `uiConfirm`, `uiBack`, `uiOpen` and `uiClose`; a Game changes them in
its Style Preset ([audio.md](audio.md)). They never carry information that is not also on screen.

## Motion in the UI

UI motion animates only position, scale and opacity. With Reduce motion the Screen transitions,
HUD count-ups, pulses, bumps and shakes become an opacity change of at most 120 ms (counters show
the new value at once), and dialogue lines appear whole instead of typing; with Reduce flashing
even that blink is removed. Loading tips change only between loads with Reduce motion, and the
title Screen's live backdrop holds a still Frame (turned on while the title shows, the orbit stops
where it is).

## Touch controls

Touch Controls are styled by the touch style sheet of `@toyart/ui` (`mountTouchCss`; classes
`.toy-touch`, `.toy-touch-stick`, `.toy-touch-knob`, `.toy-touch-button`, `.toy-touch-zone`),
positioned inside
the safe area and drawn in UI Theme colours, so High contrast and Colour vision apply to them
too. The Controls tab shows Mirror, Size (75–150 %) and Opacity (20–100 %) while Touch Controls
are on screen; see [mobile.md](mobile.md).
