# @toyart/animation

Everything that moves things over time with a toy-like feel.

Status: M04. Tweens (ANI-01) and the feel features: squash and stretch (ANI-02), spring secondary
motion (ANI-03), toy locomotion (ANI-09) and Paper Cutout motion (ANI-10), driven by the Animation
Feel Profile of the Style Preset (STY-10); since M04 skeletal playback (ANI-04), blending and state
machines (ANI-05), Animation Events (ANI-06), Stop-motion Stepping (ANI-08) and morph tracks
(ANI-13) through Animators and Animation Graphs. The binding API is §6 of the
[M01 runtime API contract](../../docs/architecture/m01-runtime-api.md#6-toyartanimation-ani-01), §10
of the [M03 contract](../../docs/architecture/m03-runtime-api.md#10-toyartanimation-the-animation-feel-profile-and-feel-components-sty-10-ani-02-ani-03-ani-09-ani-10)
and §13 of the [M04 contract](../../docs/architecture/m04-runtime-api.md#13-animation-additions-ani-04-ani-05-ani-06-ani-08-ani-13).
M21 adds the Toy Figure clip set, its built-in Animation Graph and Face Decal expressions (ANI-16,
[below](#toy-figure-clips-and-face-decals-m21)).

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
  at `t = 0` and exactly 1 at `t = 1`. Since M03 they live in `@toyart/core` (Style Transitions use
  them too); this package re-exports the same bindings.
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

## Feel (M03)

Feel Components are plain data on an Entity; the System `animation.feel` (postTick, after
`animation.tweens`) turns them into one derived Component, the **Feel Pose** (`feelPose`: position,
rotation, scale and a `base` or `center` pivot), which render applies on top of `transform` and
`mesh.offset` and interpolates like transforms (ADR 0040).

| Component       | What it does                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| `squash`        | Volume-preserving squash and stretch: `land`, `jump`, `anticipate`, `impact`, `pickup` plus airborne stretch |
| `lean`          | Leans into horizontal movement and back on skids                                                             |
| `jiggle`        | Spring wobble of the vertical scale from vertical acceleration                                               |
| `idleMotion`    | Breathing, sway, bob, collectible spin and hazard pulse, phase from the Entity id                            |
| `followThrough` | A child part (ear, antenna, sign) lagging its parent's acceleration on a spring                              |
| `toyLocomotion` | Procedural hop-walk, waddle or roll for rigid toys                                                           |
| `cutoutMotion`  | Paper Cutout idle wobble, pop-in/out, flip, fold and flutter                                                 |

- **Triggers are Tick stamps:** `squash(world, entity, kind, intensity?)` and
  `playCutout(world, entity, action)` write the kind and the current Tick; the curves are pure
  functions of Component data and Tick stamps, so feel replays exactly. The engine glue
  `engine.feelTriggers` calls `squash` on `characterLanded` and `characterJumped` (landing
  intensity from the landing speed): Diorama lands at a minimum Y scale of 0.82, Storybook at 0.70.
- **Amounts** come from the Style Preset's `animation` section (exaggeration, squash clamps,
  springs, lean, locomotion, idle, cutout), read from the Style Vector each Tick, so a Preset Blend
  blends the feel too.
- **Visual Components.** `feelPose` and every feel Component are visual: outside the default State
  Hash and never read by gameplay Tick Systems. Determinism tests hash them with
  `hashWorld(world, { components: FEEL_COMPONENT_NAMES })`.
- **No allocation:** `animation.feel` is a PERF-05 gate (`src/feel/feel_system_alloc_test.ts`).

```ts
const toy = world.spawn({
  transform: { position: { x: 0, y: 0, z: 0 } },
  mesh: { shape: "capsule", color: "hero-primary", family: "vinyl" },
  squash: {},
  lean: {},
  toyLocomotion: { style: "hop" },
  idleMotion: { breath: true },
});
squash(world, toy, "pickup"); // in a Tick System
```

## Skeletal animation (M04)

An **Animator** is authored data; the **Animator Pose** is what it computes. Both are Visual
Components (ADR 0047).

- **`animator { graph, speed, steppingFps, holdTransform, params }`** names an Animation Graph
  (`anim.*`). Adding it adds the derived `animatorPose` (live params, layer states, phases,
  weights, Pose Rows, morph weights; never authored, never saved).
- **Animation Graphs** (`animationGraphFormat`, compiled once per graph into the Resource
  `animationGraphs`; TAE5007–5009, 5012): `params` read from Component values on the same Entity
  (`{ "source": "characterState.velocity", "measure": "lengthXZ" }`) or set by code; `layers`
  (override or additive, bone `mask`, `weight`); states with a `clip`, `blend1d` or `blend2d`
  (freeform-cartesian gradient bands); per-point `nativeSpeed` (the clip plays at
  `speed / nativeSpeed`, clamped to 0.5–1.6); ordered `transitions` (`when` conditions, `atEnd`,
  `fadeS`, `from: "*"`); clip `events`; a procedural `blink` on a morph target.
- **`animation.animator`** (postTick, after `animation.tweens`, before `animation.feel`) advances
  state machines, crossfades (`easeInOutSine`), blend weights and normalized phase per Tick from the
  manifest's clip durations only, so it runs headless and replays exactly; blended clips stay
  phase-synced. It writes Pose Rows `{ clip, time, weight, layer }` that render samples
  (`render.skinning`). It allocates nothing per Tick (`animator_system_alloc_test.ts`).
- **Code API:** `setAnimatorParam(world, entity, name, value)`, `fireAnimatorTrigger(world, entity,
  name)`, `resetAnimator(world, entity)`.
- **Animation Events.** `animationEvent` is emitted when the dominant clip of a state crosses an
  authored time (`footstep`); visual consumers only (particles, later sound). No gameplay Tick System
  reads `animator`, `animatorPose` or `animationEvent`; gameplay timing uses Tick timers.
- **Stop-motion Stepping.** `AnimationFeel.steppingFps` (0 in both shipped presets) and
  `animator.steppingFps` (0 = follow the preset) change an Entity's Pose Rows and Feel Pose only when
  `⌊tickTime · fps⌋` changes; simulation and the State Hash are unchanged. The demo's wind-up mice
  run on twos (12 fps).
- **Feel interplay.** `animation.feel` skips the `toyLocomotion` layer on Entities with an
  `animator` (TAE5011 once per Entity), so a hop never doubles the walk cycle; `squash`, `lean`,
  `jiggle`, `idleMotion` and `followThrough` compose on the model root as before.

```json
{
  "id": "root",
  "animator": { "graph": "anim.windup-toy" },
  "model": {
    "asset": "mesh.char-windup-toy",
    "offset": { "position": { "x": 0, "y": -0.5, "z": 0 } }
  }
}
```

## Toy Figure clips and Face Decals (M21)

Contract: [m21-runtime-api.md §15.3–§15.4](../../docs/architecture/m21-runtime-api.md#153-clip-set-and-retargeting-animation)
(ANI-16, ADR 0128); guide [docs/procedural-art.md](../../docs/procedural-art.md#toy-figures).

- **One clip set.** `TOY_FIGURE_CLIPS` (`ToyFigureClipName`: `idle`, `walk`, `run`, `jump`,
  `fall`, `land`, `hurt`, `victory`, `interact`, `carry`, `talk`) is authored once on the Toy Rig
  as `ToyClipData`: quaternion keys per bone plus a hips height track as a ratio of the hip height.
  `retargetClip(clip, hipsHeight)` (pure) returns a `RetargetedClip` (`durationS`, `loop`,
  `tracks`) with a hips position track scaled to the figure; a bone the Toy Rig lacks is TAE5013.
  `TOY_FIGURE_RIG_BONES` repeats procgen's `TOY_RIG_BONES` (animation does not import procgen;
  `packages/engine/src/figures/figure_lists_test.ts` keeps them equal).
- **Built-ins.** `registerBuiltInAnimation(world, graphs, meshes)` registers graphs served without
  an Asset and mesh metas that graph documents may name as `model`. The engine registers
  `TOY_FIGURE_GRAPH` (`TOY_FIGURE_GRAPH_ID` = `anim.toy-figure`) over `toyFigureMeshMeta()`
  (`TOY_FIGURE_MESH_ID` = `mesh.toy-figure`, clip durations from `TOY_FIGURE_CLIP_DURATIONS`).
  The graph has params `speed`, `grounded`, `verticalSpeed`, `carrying` (number, the carry
  layer's weight), `talking` and the triggers `hurt`, `victory`, `interact`: a locomotion layer
  (idle/walk/run blend, jump, fall, land), a carry override on both arms and an additive action
  layer. Event names may carry a namespace (`face.happy`).
- **Face Decals.** The Visual Component `toyFigureFace` (`ToyFigureFace`: `expression`, `holdS`,
  `blinkSeed`; expressions `TOY_FIGURE_FACE_EXPRESSIONS`, repeating procgen's `FACE_EXPRESSIONS`)
  is written by the System `animation.faceExpression` (`faceExpressionSystem`, registered by the
  animation Plugin): an `animationEvent` named `face.<expression>` sets it and holds it
  (`FACE_HOLD_S`: happy 1.2 s, hurt 0.6 s, surprised 0.8 s, blink 0.12 s, talk 0.25 s;
  `face.neutral` ends a hold); between events a blink seeded by `blinkSeed` every
  `FACE_BLINK_INTERVAL_S` (2–5 s) for `FACE_BLINK_CLOSED_S`; while `talk` plays, `talkA`/`talkB`
  alternate at `FACE_TALK_HZ` (8 Hz). Reduced motion keeps blinks and shows a still `talkA`. It
  allocates nothing per Tick (`face_expression_alloc_test.ts`). Render shows the expression as a
  uniform atlas cell.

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
| TAE5013 | Since M21: a clip or graph targets a bone that the Toy Rig does not have.                   |

See [docs/errors.md](../../docs/errors.md#tae5001) for every code.

## Must NOT

- Write to three.js objects directly; it updates Components and `@toyart/render` applies them.
- Move physics bodies directly.
- Tween quaternions component-wise; tween an Euler field such as `mesh.offset.rotationDeg` instead.

## Later milestones

- Root motion (ANI-14), IK (ANI-11), bone springs and bone targets for follow-through (ANI-03
  bones), a `stopMotion` Style Layer for rigid toys (later); Animation LOD (ANI-15, M18).

## Dependencies

- `@toyart/core`
- `@toyart/style` (the Style Vector layout for the Animation Feel Profile)
- `@toyart/assets` (Animation Graph documents and manifest clip durations; M04)
