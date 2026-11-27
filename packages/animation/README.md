# @toyart/animation

Everything that moves things over time with a toy-like feel.

Status: M01. Tweens and easing (ANI-01) are implemented. The binding API is §6 of the
[M01 runtime API contract](../../docs/architecture/m01-runtime-api.md#6-toyartanimation-ani-01).

## What it offers

- `tween(world, entity, path, options)` tweens any numeric Component field addressed by a
  `NumericPath` such as `"transform.position.y"` or `"mesh.offset.scale.y"`. Any registered Game
  Component works: paths are checked against the registry's schemas.
- `tweenSequence` runs tweens one after another; several `tween()` calls on one Entity run in
  parallel. Delays, `yoyo` and `repeat` (`-1` = forever) are options.
- Two tweens on the **same path** both write it, and the one added later wins each Tick. Without
  `from`, a tween captures the field's value when it starts, so restarting an effect mid-way (a
  hop on a second key press) captures the in-between value; a yoyo then ends there. Restart such
  effects with `cancelTweens(world, entity, { tag })` and an explicit `from` (the sandbox's `hop`
  does).
- `cancelTweens(world, entity, { tag?, id? })` stops tweens and leaves values where they are.
- `ease(name, t)` and `EASE_NAMES`: the Penner set plus `springy`. Every curve returns exactly 0
  at `t = 0` and exactly 1 at `t = 1`.
- The `tweenFinished` event replaces completion callbacks, so tweens stay plain data.
- `animationPlugin` (registered by `createGame` in every Game): the `tweens` Component, the
  `tweenFinished` event and the `animation.tweens` System.

```ts
import { tween } from "@toyart/engine";

tween(world, toy, "mesh.offset.position.y", {
  to: 0.6,
  duration: 0.18,
  ease: "easeOutQuad",
  yoyo: true,
  repeat: 1,
  tag: "hop",
});
```

## How it works

- Running tweens live in the Entity's `tweens` Component (at most 32 per Entity). They are saved,
  inspected and replayed like any other Component data.
- `animation.tweens` runs in `postTick`, after the `physicsWriteback` label and before
  `core.hierarchy`. It advances each tween by `fixedDelta` per Tick, so tweens follow pause, time
  scale and `step()` and are deterministic.
- A tween captures its start value when its delay has passed (unless `from` is given). `by` is
  added to that start value. On completion the exact end value is written, the tween leaves the
  list and `tweenFinished` is emitted. Cancelled tweens and `repeat: -1` tweens emit nothing.
- Paths compile once per World into cached accessors. Advancing a tween does not allocate
  (`src/tween_alloc_test.ts`, `deno task test:alloc`).

## Errors

| Code    | When                                                                                        |
| ------- | ------------------------------------------------------------------------------------------- |
| TAE5001 | The path names no registered Component or field, or ends in an integer, tick, quat or list. |
| TAE5002 | Warning: the target Component disappeared while the tween ran (logged once per path).       |
| TAE5003 | Bad options: both or neither of `to`/`by`, a negative duration or delay, `repeat < -1`, ... |

See [docs/errors.md](../../docs/errors.md#tae5001) for every code.

## Must NOT

- Write to three.js objects directly; it updates Components and `@toyart/render` applies them.
- Move physics bodies directly.
- Tween quaternions component-wise; tween an Euler field such as `mesh.offset.rotationDeg` instead.

## Later milestones

- Squash and stretch (ANI-02), procedural secondary motion (ANI-03) and skeletal animation.
- Applying the "animation feel" settings from `@toyart/style`.

## Dependencies

- `@toyart/core`
- `@toyart/style` (allowed; M01 does not use it)
