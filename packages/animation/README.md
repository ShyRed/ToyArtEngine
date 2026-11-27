# @toyart/animation

Everything that moves things over time with a toy-like feel.

Status: stub. No engine features yet; the placeholder export is `animationInfo`.

## Responsibilities

- Tweens and easing curves.
- Squash & stretch, wobble, bob and other procedural secondary motion.
- Skeletal animation playback state (clips, blending) stored as component data.
- Apply the "animation feel" settings from `@toyart/style`.

## Must NOT

- Write to three.js objects directly; it updates components and `@toyart/render` applies them.
- Move physics bodies directly.

## Dependencies

- `@toyart/core`
- `@toyart/style`
