# 0125. Lighting Moods are named overrides inside a Style Preset, expanded per contributor before blending

- Status: Accepted
- Date: 2026-12-08

## Context

STY-14 (Must) adds named lighting sets (`warm-afternoon`, `misty-morning`, `golden-backlight` and
Game-defined ones) that a Level or Style Zone picks and that blend like other style sections. The
style stack blends strings discretely (the heaviest contributor wins, M03), so a Mood stored as a
plain id would snap at a zone's half-way point instead of cross-fading.

## Decision

- **Style Preset v3** adds `mood` (the active id) and `moods` (a record of `LightingMood`s), plus
  the new sections the Moods tune: `shafts`, `lighting.environment` and `fog.skyAmount`. A Mood is a
  partial override restricted to `MOOD_SECTIONS` (lighting, sky, fog, shafts, `post.grade`,
  `post.bloom` and the light-related palette keys); anything else fails with TAE4015.
- **Expansion before blending.** Each contributor is expanded first: a preset applies its own
  active Mood; a layer or zone override that names a `mood` takes that Mood from the stack's base
  preset (for a Preset Blend, the heaviest preset that defines it) and merges its own fields on top.
  The expanded, concrete values then blend by the M03 value rules (OKLab colours, shortest-path
  angles, linear scalars). The `mood` string is reported (heaviest wins) but never selects values
  after blending.
- **Migration.** v2 → v3 adds a `default` Mood with no overrides and neutral values for the new
  sections, so a migrated custom preset looks the same. Shipped presets get three Moods each.
- A Level picks a Mood through its existing `style` overrides; the Level format does not change.

## Consequences

Positive:

- A Style Zone blends from one Mood to another value by value, which the exit criterion tests.
- Moods are data in the preset files: Games add their own without code.

Negative:

- A layer naming a Mood depends on which preset is the base; a Mood missing there is ignored with
  TAE4016.
- The Style Preset format version changes (fixture, migration, generated schema and value pins all
  move together).

## Alternatives considered

- **A separate Mood document type.** Moods are tied to a preset's palette and look; a second
  document adds loading-order problems for no gain.
- **Blend Moods by id at the end.** Snaps at weight 0.5 (strings are discrete).
