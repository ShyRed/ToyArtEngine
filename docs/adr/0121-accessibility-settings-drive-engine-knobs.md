# 0121. Accessibility settings drive engine knobs; colour vision overrides only the signal colours

- Status: Accepted
- Date: 2026-12-07

## Context

M03 made accessibility settings Style Layers in the accessibility band (`reduceMotion`, and
reserved `colorAssist`, `reduceFlash`); M05 made the readable font a UI Theme switch. M18 adds
text scale, colour vision modes, high contrast, reduced flashing, more reduced-motion effects
(tilt-shift, camera lag) and assists. Several of these are not style values: text scale is a CSS
multiplier, camera lag is a spring response, and outline width for gameplay roles is per role.
Style Preset schema changes need a version bump and a migration for every preset.

## Decision

- **Knobs, not schema.** Accessibility settings set plain runtime values: `ui.theme.textScale`
  and `ui.theme.highContrast`, `renderer.accessibility` (tilt-shift scale, camera lag scale,
  outline scale and opacity floor, flash intensity, bloom), `input.toggleMode`,
  `time.assistScale`, `physics.assists`, `game.targetAssist.alwaysOn`. All are uniforms or CPU
  values: nothing rebuilds. The Style Preset schema does not change.
- **The existing `reduceMotion` Style Layer stays** for what is style (motion scale, shake, roll);
  the settings applier adds the renderer knobs alongside it.
- **Colour vision changes only the signal colours.** Style Layers `colorVision.protanopia`,
  `.deuteranopia` and `.tritanopia` override the Signal Slots (hero, collectible, hazard and its
  stripe, UI status and primary/secondary colours) and the Player Colours with one checked set per
  mode. The checker simulates each mode and requires a minimum OKLab distance between signals and
  against ground colours.
- **Never colour alone.** Every engine signal also has a shape, icon, pattern or text, listed in
  `docs/accessibility.md` and kept in sync by a test.
- High contrast is a UI Theme variant plus thicker, opaque gameplay outlines (the M03
  `colorAssist` row, now a setting).

## Consequences

Positive:

- No Style Preset migration; every preset and every Game's preset works with every setting.
- Signal colours stay distinguishable in each mode without filtering the whole frame.

Negative:

- In a colour vision mode the signal colours are the same for every Style Preset; a Game's own
  preset loses its custom hero and hazard hues in that mode.
- Knobs are spread across packages; the settings applier table is the one place that lists them.

## Alternatives considered

- **New Style Vector sections for every knob.** A schema bump for values that are not style.
- **Full-frame daltonization filters.** Shift every colour of the art style and still fail for
  some pairs.
