# 0040. Feel as derived visual Tick data

- Status: Accepted
- Date: 2026-11-28

## Context

M03 adds the Animation Feel Profile (STY-10) and the feel features squash and stretch (ANI-02),
spring secondary motion (ANI-03), toy locomotion (ANI-09) and cutout motion (ANI-10). The
controllable toy must squash on landing by amounts from the profile. Feel must look the same in
captures, split views and replays, so it cannot depend on Frame timing. But the M02 Input
Recordings store State Hashes of the whole World: any new Component on a recorded Entity would
change every hash and force regenerating the recordings, which would hide real determinism
regressions.

## Decision

- **Feel Components are evaluated in `postTick`.** The System `animation.feel` turns `squash`,
  `lean`, `jiggle`, `idleMotion`, `followThrough`, `toyLocomotion` and `cutoutMotion` into one
  derived Component, the **Feel Pose** (`feelPose`), which render reads by name and interpolates like
  `transform`. Curves are pure functions of Component data and Tick stamps.
- **Triggers are Tick stamps.** Engine glue `engine.feelTriggers` turns `characterLanded` and
  `characterJumped` into `squash(world, entity, "land" | "jump", intensity)`; landing intensity is
  `clamp((speed − 1) / 7, 0, 1)` scaled by the profile's exaggeration (Diorama lands at 0.82,
  Storybook at 0.70).
- **Visual Components.** Core gains `ComponentOptions.visual` (default false). Visual Components hold
  presentation state: they are excluded from the default `hashWorld` set and gameplay Tick Systems
  never read them (a source-scan test enforces it). Every feel Component, `feelPose`, `readability`,
  `styleOverride`, `styleZone`, `styleAnchor`, `paperCutout`, `parallaxLayer` and `particleEmitter`
  are visual. Determinism tests hash them explicitly with `hashWorld(world, { components })`.
- M01 tweens on `mesh.offset` keep working; the Feel Pose is a separate layer on top.

## Consequences

Positive:

- Feel is deterministic and replays exactly, without touching gameplay state.
- The M02 recordings keep their State Hashes; adding feel to recorded Levels needs no regeneration.
- Presentation data can grow without breaking replays or, later, network State Hashes.

Negative:

- Visual state is outside the default hash, so a feel bug does not fail a replay test; feel has its
  own determinism tests.
- Gameplay can never react to visual state (by design); a gameplay need must use a non-visual
  Component.

## Alternatives considered

- **Feel as Frame-time animation in render.** Depends on Frame timing; captures and split views
  disagree.
- **Feel Components in the default hash and regenerate the recordings.** Loses the M02 recordings
  as a regression check.
- **Write feel into `transform.scale`.** Gameplay and physics would see the squash.
