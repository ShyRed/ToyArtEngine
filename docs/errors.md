# Error codes

Every ToyArtEngine error carries a stable code: `TAE` plus 4 digits. The first digit is the owning
package, the second digit the area ([ADR 0027](adr/0027-actionable-errors-and-error-code-ranges.md),
[M01 contract §10](architecture/m01-runtime-api.md#10-errors-error-codes-and-logging-dev-11-dev-12)).
Codes are never reused or renumbered; a retired code stays here marked "retired".

Each error message has the same shape, so people and AI agents can act on it without guessing:

```text
<code> <title>: <what happened>
Why: <why it is an error>
Fix: <what to do>
Docs: docs/errors.md#<code>
```

Validation errors add a `Problems:` list with one `- <path>: <message>` line per problem. Errors at
level "warn" are logged with their code (`getLogger(category).warn(error)`) instead of thrown.

| Range   | Owner                                                      |
| ------- | ---------------------------------------------------------- |
| TAE10xx | core: World, Entities, Components, schemas, queries        |
| TAE11xx | core: Systems, scheduler, loop, time, events               |
| TAE12xx | core: registry, Plugins, Resources, event registration     |
| TAE13xx | core: random, math, debug draw                             |
| TAE2xxx | render                                                     |
| TAE3xxx | input                                                      |
| TAE4xxx | style                                                      |
| TAE5xxx | animation                                                  |
| TAE6xxx | physics (M02)                                              |
| TAE7xxx | world, Levels, Prefabs, assets, serialization (M04)        |
| TAE8xxx | net and protocol: 80xx–84xx TS client, 85xx–89xx C# server |
| TAE9xxx | engine: `createGame`, automation, dev tools, editor        |

`packages/engine/src/errors_catalog_test.ts` keeps this file and the catalogs in sync: every code has
exactly one `## <code> <title>` heading with its anchor, and every heading has a code.

<a id="tae1001"></a>

## TAE1001 Unknown Component

- Level: error (thrown)
- Factory: `coreErrors.unknownComponent` in `@toyart/core`
- Raised by: spawn, add, ensure, remove, has, query, automation, Level data

Typical causes: a typo in the Component name, or a Component whose Plugin is not in
`createGame({ plugins })` (or not in the Plugin's `components` list). The message lists similar
names.

```ts
// Before: "mover" is defined but never registered.
const game = createGame({ headless: true });
game.world.spawn({ mover: { speed: 1 } }); // TAE1001

// After: register the Plugin that lists the Component.
const hello = definePlugin({ name: "hello", components: [Mover] });
const fixed = createGame({ headless: true, plugins: [hello] });
```

<a id="tae1002"></a>

## TAE1002 Entity not alive

- Level: error (thrown)
- Factory: `coreErrors.entityNotAlive` in `@toyart/core`
- Raised by: add/remove on a despawned Entity

<a id="tae1003"></a>

## TAE1003 Invalid Component data

- Level: error (thrown)
- Factory: `coreErrors.invalidComponentData` in `@toyart/core`
- Raised by: spawn/add/emit/automation set/Level load validation (all problems)

Typical causes: a value outside a field's `min`/`max`, a wrong type (a string for a number), an
enum value that is not listed, or a list longer than `maxLength`. The `Problems:` list names every
field path at once, so fix them all before retrying.

```ts
// Before: the sandbox Mover schema has speed max 20.
world.spawn({ mover: { speed: 40 } }); // TAE1003, Problems: - mover.speed: ...

// After: stay inside the schema, or change the schema if the limit is wrong.
world.spawn({ mover: { speed: 4 } });
```

<a id="tae1004"></a>

## TAE1004 Invalid name

- Level: error (thrown)
- Factory: `coreErrors.invalidName` in `@toyart/core`
- Raised by: names of Components, Resources, Events, Plugins, System keys, labels; `id`

<a id="tae1005"></a>

## TAE1005 Invalid field definition

- Level: error (thrown)
- Factory: `coreErrors.invalidFieldDefinition` in `@toyart/core`
- Raised by: `field.*` options, defaults outside ranges

<a id="tae1006"></a>

## TAE1006 Parent cycle

- Level: error (thrown)
- Factory: `coreErrors.parentCycle` in `@toyart/core`
- Raised by: core.hierarchy

<a id="tae1007"></a>

## TAE1007 Runaway hook cascade

- Level: error (thrown)
- Factory: `coreErrors.flushRunaway` in `@toyart/core`
- Raised by: more than 16 hook rounds

<a id="tae1008"></a>

## TAE1008 Query has several members

- Level: error (thrown)
- Factory: `coreErrors.querySingleAmbiguous` in `@toyart/core`
- Raised by: `query.single()` with several members

<a id="tae1101"></a>

## TAE1101 System order cycle

- Level: error (thrown)
- Factory: `coreErrors.systemOrderCycle` in `@toyart/core`
- Raised by: schedule resolution

<a id="tae1102"></a>

## TAE1102 Unknown order reference

- Level: error (thrown)
- Factory: `coreErrors.unknownOrderReference` in `@toyart/core`
- Raised by: `after`/`before` (did-you-mean)

Typical causes: a typo, a short name of another Plugin's System (use the full `plugin.system`
name), or a label no System declares. Reserved engine labels (`physics`, `physicsWriteback`, ...)
may be named before their Plugin exists.

```ts
// Before: "tween" is not a System name.
defineSystem({ phase: "postTick", before: ["animation.tween"], run });

// After: the full name as game.printSystems() shows it.
defineSystem({ phase: "postTick", before: ["animation.tweens"], run });
```

<a id="tae1103"></a>

## TAE1103 Order reference in another phase

- Level: error (thrown)
- Factory: `coreErrors.crossPhaseOrder` in `@toyart/core`
- Raised by: `after`/`before` naming a System in another phase

<a id="tae1104"></a>

## TAE1104 Invalid step count

- Level: error (thrown)
- Factory: `coreErrors.invalidStepCount` in `@toyart/core`
- Raised by: `step(ticks)` not a non-negative safe integer

<a id="tae1105"></a>

## TAE1105 Catch-up limit reached

- Level: warn (logged with the code)
- Factory: `coreErrors.catchUpLimitReached` in `@toyart/core`
- Raised by: frame loop dropped Ticks (rate-limited)

Typical causes: one long Frame (a stall while loading, a debugger pause, a GC spike). Browser Games
start the first Frame after a hidden tab becomes visible with delta 0, so switching tabs does not log
it. If it repeats every second, the Ticks themselves are too slow: record a Frame in the browser's
performance panel (per-System timings arrive with DEV-10), or lower `tickRate`.

<a id="tae1106"></a>

## TAE1106 Time scale out of range

- Level: error (thrown)
- Factory: `coreErrors.timeScaleOutOfRange` in `@toyart/core`
- Raised by: `setScale` outside 0..4 or NaN

<a id="tae1107"></a>

## TAE1107 System failed

- Level: error (thrown)
- Factory: `coreErrors.systemFailed` in `@toyart/core`
- Raised by: wraps an error thrown by a System (system, phase, tick, cause)

<a id="tae1108"></a>

## TAE1108 Undeclared event read

- Level: error (thrown)
- Factory: `coreErrors.undeclaredEventRead` in `@toyart/core`
- Raised by: `ctx.events.read` of a name not in `reads`

Typical cause: a System reads an event type it did not declare, so the scheduler cannot know it
depends on it.

```ts
// Before
defineSystem({
  run(world, { events }) {
    for (const e of events.read("propBumped")) {}
  },
});

// After: declare the read.
defineSystem({
  reads: ["propBumped"],
  run(world, { events }) {
    for (const e of events.read("propBumped")) {}
  },
});
```

<a id="tae1109"></a>

## TAE1109 Event backlog overflow

- Level: warn (logged with the code)
- Factory: `coreErrors.eventBacklogOverflow` in `@toyart/core`
- Raised by: more than `maxEventBacklog` unread events of one type

<a id="tae1110"></a>

## TAE1110 Called inside a phase

- Level: error (thrown)
- Factory: `coreErrors.calledInsidePhase` in `@toyart/core`
- Raised by: `step`, `advance`, `loadLevel` or `world.flush` called from inside a phase

<a id="tae1111"></a>

## TAE1111 Simulation disposed

- Level: error (thrown)
- Factory: `coreErrors.simulationDisposed` in `@toyart/core`
- Raised by: any Simulation method after `dispose()`

<a id="tae1112"></a>

## TAE1112 Invalid simulation options

- Level: error (thrown)
- Factory: `coreErrors.invalidSimulationOptions` in `@toyart/core`
- Raised by: `createSimulation` options out of range (all problems)

<a id="tae1113"></a>

## TAE1113 Unknown System

- Level: error (thrown)
- Factory: `coreErrors.unknownSystem` in `@toyart/core`
- Raised by: `setSystemEnabled` with an unknown full name (did-you-mean)

<a id="tae1114"></a>

## TAE1114 Invalid Perspective

- Level: error (thrown)
- Factory: `coreErrors.invalidPerspective` in `@toyart/core`
- Raised by: `perspective.set()` and the Level validation of `loadLevel`/`level.request` with a value
  that is not one of `PERSPECTIVES` (did-you-mean); an unknown `SimulationOptions.perspective`
  is a TAE1112 problem instead (M02 contract §3.2)

<a id="tae1201"></a>

## TAE1201 Duplicate name

- Level: error (thrown)
- Factory: `coreErrors.duplicateName` in `@toyart/core`
- Raised by: registry (names both Plugins)

<a id="tae1202"></a>

## TAE1202 Unknown Resource

- Level: error (thrown)
- Factory: `coreErrors.unknownResource` in `@toyart/core`
- Raised by: `world.resource` (did-you-mean)

<a id="tae1203"></a>

## TAE1203 Registry frozen

- Level: error (thrown)
- Factory: `coreErrors.registryFrozen` in `@toyart/core`
- Raised by: registration after `createSimulation` returned

<a id="tae1204"></a>

## TAE1204 Unknown event

- Level: error (thrown)
- Factory: `coreErrors.unknownEvent` in `@toyart/core`
- Raised by: `emit`, `reads`, `reader` (did-you-mean)

<a id="tae1301"></a>

## TAE1301 Invalid Seed part

- Level: error (thrown)
- Factory: `coreErrors.invalidSeedPart` in `@toyart/core`
- Raised by: `deriveSeed` number part not a safe integer (TS and C#)

<a id="tae1302"></a>

## TAE1302 Invalid Seed string

- Level: error (thrown)
- Factory: `coreErrors.invalidSeedString` in `@toyart/core`
- Raised by: `deriveSeed` string with a lone surrogate (TS and C#)

<a id="tae1303"></a>

## TAE1303 Invalid random arguments

- Level: error (thrown)
- Factory: `coreErrors.invalidRandomArguments` in `@toyart/core`
- Raised by: `int` bounds, `pick` on empty, bad weights

<a id="tae1304"></a>

## TAE1304 Debug draw overflow

- Level: warn (logged with the code)
- Factory: `coreErrors.debugDrawOverflow` in `@toyart/core`
- Raised by: more debug shapes than the buffers hold

<a id="tae2001"></a>

## TAE2001 No renderer backend

- Level: error (thrown)
- Factory: `renderErrors.noRendererBackend` in `@toyart/render`
- Raised by: neither WebGPU nor WebGL2 (or forced backend unavailable)

<a id="tae2002"></a>

## TAE2002 Renderer unavailable

- Level: error (thrown)
- Factory: `renderErrors.rendererUnavailable` in `@toyart/render`
- Raised by: capture headless or before `start()` finished

<a id="tae2003"></a>

## TAE2003 Several active cameras

- Level: warn (logged with the code)
- Factory: `renderErrors.multipleActiveCameras` in `@toyart/render`
- Raised by: more than one active `camera`

<a id="tae2004"></a>

## TAE2004 No active camera

- Level: warn (logged with the code)
- Factory: `renderErrors.noActiveCamera` in `@toyart/render`
- Raised by: no active `camera` while rendering (default pose at the origin)

<a id="tae2005"></a>

## TAE2005 Capture failed

- Level: error (thrown)
- Factory: `renderErrors.captureFailed` in `@toyart/render`
- Raised by: readback or encode failure

<a id="tae2006"></a>

## TAE2006 Renderer lost

- Level: error (logged with the code)
- Factory: `renderErrors.rendererLost` in `@toyart/render`
- Raised by: the WebGPU device's `lost` promise or the canvas's `webglcontextlost` event after a
  successful start (a device destroyed by `stop()` is not reported)

<a id="tae2007"></a>

## TAE2007 Invalid camera settings

- Level: warn (logged once per camera per change)
- Factory: `renderErrors.invalidCameraSettings` in `@toyart/render`
- Raised by: `render.camera` when `camera.bounds.min` exceeds `bounds.max` on some axis, or
  `rigSettings.minPitchDeg` exceeds `maxPitchDeg`; the invalid part is ignored (M02 contract §8.1)

<a id="tae3001"></a>

## TAE3001 Unknown input name

- Level: error (thrown)
- Factory: `inputErrors.unknownInputName` in `@toyart/input`
- Raised by: Action/Axis name with no options entry (automation, injection)

Typical causes: a typo (`"jmp"`), or a Game Action that is not in `createGame({ input })`. The
defaults are listed in `defaultInputOptions`; Game Actions are added there and augment
`InputActions`.

```ts
game.input.press("jmp"); // Before: TAE3001 (did you mean "jump"?)
game.input.press("jump"); // After
```

<a id="tae3002"></a>

## TAE3002 Unknown Binding

- Level: error (thrown)
- Factory: `inputErrors.unknownBinding` in `@toyart/input`
- Raised by: Binding string not in the union

<a id="tae3003"></a>

## TAE3003 Binding dimension mismatch

- Level: error (thrown)
- Factory: `inputErrors.bindingDimensionMismatch` in `@toyart/input`
- Raised by: button binding on an Axis, 1D on a 2D Axis, and so on

<a id="tae3004"></a>

## TAE3004 Invalid Axis value

- Level: error (thrown)
- Factory: `inputErrors.invalidAxisValue` in `@toyart/input`
- Raised by: injected value of the wrong shape or non-finite

<a id="tae3005"></a>

## TAE3005 Invalid input option

- Level: error (thrown)
- Factory: `inputErrors.invalidInputOption` in `@toyart/input`
- Raised by: `createInputPlugin`/`createGame({ input })` options out of range or malformed
  (`deadzone`, `touchControls`, `pointerLock`, `devices`, an `actions`/`axes` entry that is not a
  list), and an `InjectOptions.ticks` that is not a non-negative safe integer

<a id="tae3006"></a>

## TAE3006 Invalid input recording

- Level: error (thrown, every problem listed)
- Factory: `inputErrors.invalidInputRecording` in `@toyart/input`
- Raised by: `parseInputRecording` and `game.input.replay` (wrong format or version, unsorted Ticks,
  bad flags or values, unknown Action/Axis/device names, a tick rate different from the Game's;
  M02 contract §9.4)

<a id="tae3007"></a>

## TAE3007 Input recording conflict

- Level: error (thrown)
- Factory: `inputErrors.inputRecordingConflict` in `@toyart/input`
- Raised by: `startRecording`, `stopRecording` or `replay` in the wrong state (recording and replay are
  exclusive)

<a id="tae3008"></a>

## TAE3008 Invalid haptic effect

- Level: error (thrown)
- Factory: `inputErrors.invalidHapticEffect` in `@toyart/input`
- Raised by: `haptics.play` with an unknown preset or an invalid pattern (magnitudes outside 0..1,
  duration outside 1..5000 ms) and the `haptics.intensity` setter outside 0..1 (M02 contract §9.3)

<a id="tae3009"></a>

## TAE3009 Input consume outside Tick

- Level: error (thrown)
- Factory: `inputErrors.inputConsumeOutsideTick` in `@toyart/input`
- Raised by: `input.consume` from a frame phase or outside phases (M02 contract §9.2)

<a id="tae4001"></a>

## TAE4001 Invalid Style Preset

- Level: error (thrown)
- Factory: `styleErrors.invalidStylePreset` in `@toyart/style`
- Raised by: `validateStylePreset` (all problems)

<a id="tae4002"></a>

## TAE4002 Unknown palette slot

- Level: error (thrown)
- Factory: `styleErrors.unknownPaletteSlot` in `@toyart/style`
- Raised by: `resolveColor` (render logs it as warn and uses magenta)

Typical causes: a palette slot name with a typo, or a slot from another Style Preset. A magenta mesh
in the browser is this warning. Use a slot the preset defines (`style.preset.palette`) or a Hex color.

```ts
mesh: {
  color: "felt-gras";
} // Before: TAE4002, renders magenta
mesh: {
  color: "felt-grass";
} // After (or a Hex such as "#5A8F4E")
```

<a id="tae4003"></a>

## TAE4003 Unknown Style Preset

- Level: error (thrown)
- Factory: `styleErrors.unknownStylePreset` in `@toyart/style`
- Raised by: unknown preset id

<a id="tae4004"></a>

## TAE4004 Unsupported style override

- Level: error (thrown)
- Factory: `styleErrors.unsupportedStyleOverride` in `@toyart/style`
- Raised by: palette id string in an override (supported from STY-04)

<a id="tae5001"></a>

## TAE5001 Invalid tween path

- Level: error (thrown)
- Factory: `animationErrors.tweenPathInvalid` in `@toyart/animation`
- Raised by: path unknown or not numeric (quaternion fields included)

Typical causes: a typo in the path, a Component that is not registered, or a path that ends in a
non-numeric field. Tween a `number` field or one component of a `vec2`/`vec3`; rotations are
tweened through `mesh.offset.rotationDeg.y` (degrees), not the `transform.rotation` quaternion.

```ts
tween(world, toy, "transform.rotation.y", { by: 1, duration: 1 }); // Before: TAE5001
tween(world, toy, "mesh.offset.rotationDeg.y", { by: 90, duration: 1 }); // After
```

<a id="tae5002"></a>

## TAE5002 Tween target missing

- Level: warn (logged with the code)
- Factory: `animationErrors.tweenTargetMissing` in `@toyart/animation`
- Raised by: target Component missing when the tween advances

<a id="tae5003"></a>

## TAE5003 Invalid tween options

- Level: error (thrown)
- Factory: `animationErrors.invalidTweenOptions` in `@toyart/animation`
- Raised by: both/neither `to`/`by`, negative duration, repeat < -1

<a id="tae6001"></a>

## TAE6001 Physics not ready

- Level: warn (logged once per Game)
- Factory: `physicsErrors.physicsNotReady` in `@toyart/physics`
- Raised by: `physics.sync` in a Tick before the physics Plugin's `load` finished; `await game.start()`
  before stepping (M02 contract §4.11)

<a id="tae6002"></a>

## TAE6002 Rapier load failed

- Level: error (thrown from `start()`, `cause` = the import or init error)
- Factory: `physicsErrors.rapierLoadFailed` in `@toyart/physics`
- Raised by: the physics Plugin's `load` when the Rapier module cannot be imported or initialized
  (check the Rapier chunk and a CSP that allows `'wasm-unsafe-eval'`)

<a id="tae6003"></a>

## TAE6003 Invalid physics options

- Level: error (thrown, every problem listed)
- Factory: `physicsErrors.invalidPhysicsOptions` in `@toyart/physics`
- Raised by: `createGame({ physics })`/`createPhysicsPlugin`: non-finite gravity, a layer name that is not
  camelCase, a duplicate layer, more than 16 layers, an ignored pair or camera blocking layer
  naming an unknown layer, `maxContactEventsPerTick` outside 1..4096 or `solverIterations` outside
  1..16 (M02 contract §4.1)

<a id="tae6004"></a>

## TAE6004 Physics world poisoned

- Level: error (logged with the cause)
- Factory: `physicsErrors.physicsWorldPoisoned` in `@toyart/physics`
- Raised by: a Rapier call that threw inside a physics System, `settle` or `reset`; the Rapier World is
  rebuilt from Components, and a second poison within 60 Ticks stops the System (TAE1107; M02
  contract §7.5)

<a id="tae6005"></a>

## TAE6005 Physics reset with bodies

- Level: error (thrown)
- Factory: `physicsErrors.physicsResetWithBodies` in `@toyart/physics`
- Raised by: `physics.reset()` while physics Entities exist (`loadLevel` despawns them first)

<a id="tae6006"></a>

## TAE6006 EntityId beyond the physics pair keys

- Level: error (logged once per Game; the body is still built)
- Factory: `physicsErrors.entityIdBeyondPairKeys` in `@toyart/physics`
- Raised by: the Rapier backend when an Entity whose id is at least 2^26 gets a physics body:
  trigger, contact and one-way pair keys (`a × 2^26 + b`, M02 contract §4.8 rule 7) are unique
  only below that. EntityIds are never reused, so a long session that spawns many short-lived
  Entities (about 60 per Tick for 13 hours) reaches it; pool such Entities instead.

<a id="tae6101"></a>

## TAE6101 Unknown collision layer

- Level: error (logged at body build, the body is skipped; thrown by queries and `explode`)
- Factory: `physicsErrors.unknownCollisionLayer` in `@toyart/physics`
- Raised by: a `collider.layer`, `characterController.layer` or query `layers` entry that is not a
  registered Collision Layer (did-you-mean; M02 contract §4.2)

<a id="tae6102"></a>

## TAE6102 Invalid collider shape

- Level: error (logged, the collider is skipped)
- Factory: `physicsErrors.invalidColliderShape` in `@toyart/physics`
- Raised by: body build with inconsistent shape data: a trimesh index out of range or not a multiple of 3,
  a heightfield with `heights.length` other than rows × columns, a hull Rapier rejects, or a
  trimesh on a dynamic body (M02 contract §4.4)

<a id="tae6103"></a>

## TAE6103 Physics without transform

- Level: error (logged once per Entity)
- Factory: `physicsErrors.physicsWithoutTransform` in `@toyart/physics`
- Raised by: an Entity with `rigidBody`, `collider` or `characterController` but no `transform`

<a id="tae6104"></a>

## TAE6104 Physics body with parent

- Level: warn (the body is skipped)
- Factory: `physicsErrors.physicsBodyWithParent` in `@toyart/physics`
- Raised by: body build for a `rigidBody` on an Entity with `parent` (`core.hierarchy` would overwrite
  the simulated transform; use a compound collider or a joint)

<a id="tae6105"></a>

## TAE6105 Conflicting physics Components

- Level: error (logged, nothing is built for the Entity)
- Factory: `physicsErrors.conflictingPhysicsComponents` in `@toyart/physics`
- Raised by: body build for `characterController` together with `rigidBody` or `collider`

<a id="tae6106"></a>

## TAE6106 Collider auto-fit without mesh

- Level: error (logged, the collider is skipped)
- Factory: `physicsErrors.colliderAutoFitWithoutMesh` in `@toyart/physics`
- Raised by: body build for `collider.shape.kind: "auto"` on an Entity without `mesh`

<a id="tae6107"></a>

## TAE6107 No physics body

- Level: warn (logged once per Entity)
- Factory: `physicsErrors.noPhysicsBody` in `@toyart/physics`
- Raised by: a queued `applyImpulse`/`applyKnockback` whose target has no dynamic body or Character
  Controller when the work runs (spawned this Tick, fixed, kinematic or no physics Components)

<a id="tae6108"></a>

## TAE6108 Platform path needs kinematic body

- Level: warn (logged once per Entity)
- Factory: `physicsErrors.platformPathNeedsKinematicBody` in `@toyart/physics`
- Raised by: `physics.sync` for a `platformPath` on an Entity whose `rigidBody.kind` is not
  `kinematicPosition` (or without `rigidBody`); the path is ignored

<a id="tae6109"></a>

## TAE6109 Invalid physics helper arguments

- Level: error (thrown, every problem listed)
- Factory: `physicsErrors.invalidPhysicsHelperArguments` in `@toyart/physics`
- Raised by: `applyImpulse`, `applyKnockback`, `explode` or `teleport` with non-finite vectors, a
  non-positive radius or a negative stun time

<a id="tae6201"></a>

## TAE6201 Invalid character shape

- Level: error (logged, nothing is built)
- Factory: `physicsErrors.invalidCharacterShape` in `@toyart/physics`
- Raised by: body build for a `characterController` with `height < 2 × radius`

<a id="tae6301"></a>

## TAE6301 Invalid query arguments

- Level: error (thrown, every problem listed)
- Factory: `physicsErrors.invalidQueryArguments` in `@toyart/physics`
- Raised by: `raycast`, `shapeCast`, `overlap` and the query part of `explode` with non-finite values, a
  zero direction, a negative `maxDistance` or a non-positive shape size

<a id="tae6302"></a>

## TAE6302 Contact events dropped

- Level: warn (at most once per second)
- Factory: `physicsErrors.contactEventsDropped` in `@toyart/physics`
- Raised by: `physics.step` when more than `maxContactEventsPerTick` enters or impacts of one type
  happened in one Tick (exits are never dropped; M02 contract §4.8)

<a id="tae6401"></a>

## TAE6401 Invalid joint

- Level: error (logged, the joint is skipped)
- Factory: `physicsErrors.invalidJoint` in `@toyart/physics`
- Raised by: joint build when `joint.other` is the Entity itself or has no body, the axis is zero, or
  `limits.min > limits.max` (M02 contract §6.3)

<a id="tae9001"></a>

## TAE9001 Container not found

- Level: error (thrown)
- Factory: `engineErrors.containerNotFound` in `@toyart/engine`
- Raised by: `createGame`/`start` container

<a id="tae9002"></a>

## TAE9002 Editor disabled

- Level: error (thrown)
- Factory: `engineErrors.editorDisabled` in `@toyart/engine`
- Raised by: `openEditor()` with `editor: false`

<a id="tae9003"></a>

## TAE9003 Game stopped

- Level: error (thrown)
- Factory: `engineErrors.gameStopped` in `@toyart/engine`
- Raised by: any Game method after `stop()`

<a id="tae9004"></a>

## TAE9004 Invalid URL option

- Level: warn (logged with the code)
- Factory: `engineErrors.invalidUrlOption` in `@toyart/engine`
- Raised by: unparsable `?renderer`, `?seed`, `?log`, `?debug`, `?automation`

<a id="tae9005"></a>

## TAE9005 Unknown Entity

- Level: error (thrown)
- Factory: `engineErrors.unknownEntity` in `@toyart/engine`
- Raised by: automation call with an id that is not alive

<a id="tae9006"></a>

## TAE9006 Game already started

- Level: error (thrown)
- Factory: `engineErrors.gameAlreadyStarted` in `@toyart/engine`
- Raised by: a second `start()`

<a id="tae9007"></a>

## TAE9007 Level request replaced

- Level: warn
- Factory: `engineErrors.levelRequestReplaced` in `@toyart/engine`
- Raised by: a second `level.request` before the pending switch ran (the last request wins; M02
  contract §10.3)

<a id="tae9008"></a>

## TAE9008 Replay Level mismatch

- Level: error (thrown)
- Factory: `engineErrors.replayLevelMismatch` in `@toyart/engine`
- Raised by: `replayRecording` when `recording.meta.level` names a different Level than
  `options.level` (M02 contract §10.5)

<a id="tae9009"></a>

## TAE9009 Replay of a recording started after Tick 0

- Level: error (thrown)
- Factory: `engineErrors.replayStartsAfterTickZero` in `@toyart/engine`
- Raised by: `replayRecording` when `recording.meta.startTick` is set and not 0: the recording
  was started after Tick 0 (for example through `__toyart.input.startRecording` in a running
  Game), and press stamps, timers and platform phases count absolute Ticks (M02 contract §9.4,
  §10.5)

<a id="tae9010"></a>

## TAE9010 Level request before the Simulation exists

- Level: error (thrown)
- Factory: `engineErrors.levelRequestBeforeStart` in `@toyart/engine`
- Raised by: `level.request` from a Plugin's `setup`, which runs inside `createGame` before the
  Simulation exists (M02 contract §10.3). Pass `createGame({ level })`, call `game.loadLevel`
  after `start()`, or request from a System.
