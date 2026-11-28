# M01 runtime API contract

- Status: accepted for implementation (milestone [M01 Hello Toy World](../roadmap/m01-hello-toy-world.md))
- Date: 2026-11-27
- Toolchain: Deno 2.9.5 (TypeScript 6.0.3), three.js 0.187.0, .NET SDK 11.0.100

Several engineers implement M01 against this document **in parallel**. It fixes every exported name,
signature, semantic rule, error code and test location in M01. If an older document disagrees, this
document wins for M01, and §16 lists the doc fixes that ship in the same change. Terms follow
[CONTEXT.md](../../CONTEXT.md) exactly. One new ECS term, **Resource** (a typed World singleton), is
added to CONTEXT.md in M01 (§16).

How to read the signatures:

- Code blocks are the **public contract**: names, parameters, return types and doc comments.
  Implementations may add private helpers but must not add, rename or change public exports without
  updating this document.
- "Inside a phase" means "while the scheduler runs a phase's Systems, including that phase's flush".
  "Outside a phase" means setup code, Level setup, tests and automation calls between Frames.
- MUST, MUST NOT and "throws TAEnnnn" are binding, and each one has a test (§14).

## Contents

0. Decisions at a glance
1. Invariants
2. Packages and file layout
3. `@toyart/core`
4. `@toyart/style`
5. `@toyart/input`
6. `@toyart/animation`
7. `@toyart/render`
8. `@toyart/engine`
9. Seeded random (TS and C#)
10. Errors, error codes and logging (TS and C#)
11. Cross-package seams
12. Usage examples
13. The sandbox "hello" Level
14. Tests, bench and Playwright plan
15. Implementation order for parallel work
16. Doc, ADR and stub changes shipped with M01
17. Deferred to later milestones

---

## 0. Decisions at a glance

| Topic               | Decision                                                                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Component identity  | **String names** everywhere: code, Level JSON, automation, editor, network. Names are camelCase.                                                                                                                                                  |
| Component typing    | `defineComponent(name, { doc, fields })`. The TS type is **inferred from the schema**. One augmentation line per Component (`interface ComponentTypes { mover: ComponentData<typeof Mover> }`) types every string API. Nothing is declared twice. |
| Registration        | Only through a **Plugin** (`definePlugin({ name, components, resources, events, behaviors, systems, setup })`). System names are auto-prefixed: key `move` in Plugin `hello` becomes `hello.move`.                                                |
| Systems             | Plain functions `(world, ctx) => void`. A bare function runs in `tick`. `defineSystem({...})` adds a phase, declared queries, declared event reads, ordering and labels.                                                                          |
| Time in Systems     | `ctx.time` is typed by phase: `TickTime` (no `alpha`) in Tick phases, `FrameTime` in frame phases. `ctx.dt` is always the correct delta for the phase.                                                                                            |
| Queries             | Systems **declare** queries (`queries: { movers: { with: ["transform", "mover"] } }` → `ctx.queries.movers`). They resolve once and never allocate. `world.query(spec)` is for setup code.                                                        |
| Structural changes  | **One rule:** inside a phase, `spawn`/`despawn`/`add`/`remove` change nothing the World reports until the phase-end flush. Outside a phase they apply immediately.                                                                                |
| Events              | Registered with a payload schema. Each declared reader sees each event **exactly once**, through per-reader cursors with a hard backlog cap.                                                                                                      |
| Stepping            | One contract everywhere (`game.step`, `simulation.step`, `__toyart.step`). Synchronous. Runs `input` once, then exactly n Ticks, then the frame phases once with `alpha = 1`.                                                                     |
| Headless            | `createGame({ headless: true })` returns a `HeadlessGame`. It has **no** `renderer` property, so `capture()` on it fails at compile time. `@toyart/render/mod.ts` never statically imports three.js.                                              |
| Level vs Plugin     | `defineLevel({ name, entities, setup })`: plain `SpawnData[]` plus an optional setup function. A Level is separate from Plugins and is ready to become Level JSON in M04.                                                                         |
| Behavior            | `defineBehavior({ component, systems })`, registered in a Plugin's `behaviors`. The registry marks the Component as attachable by name.                                                                                                           |
| Camera              | A single active `camera` Component just works. Spring and follow state are derived render state, so no frame-phase System writes Component data.                                                                                                  |
| Input injection     | One signature everywhere: `press(action, { ticks? })`, `release(action)`, `setAxis(axis, value, { ticks? })`, `clear()`. `value` is `{ x, y }` for 2D Axes and a number for 1D Axes.                                                              |
| PRNG                | **xoshiro128\*\*** with murmur3-`fmix32` seeding. `deriveSeed` = **MurmurHash3_x86_32** over tagged little-endian words. One shared vector file, asserted by `deno test` and `dotnet test`.                                                       |
| Errors              | `ToyArtError` with `code` (`TAE` + 4 digits, first digit = owning package), `why`, `fix`, `docs`, `details` and `problems`. Validation reports every problem at once.                                                                             |
| Defaults            | Seed 1. 60 Hz Tick. At most 5 catch-up Ticks. Style Preset `"diorama"`. Default Bindings for `move`, `look`, `zoom`, `jump` and `interact`.                                                                                                       |
| Declaration merging | Verified on day 0 with Deno 2.9.5 / TS 6.0.3, through the workspace `@toyart/engine` re-export and through a Client Sync style import map. A regression test keeps it verified (§14).                                                             |

---

## 1. Invariants

Each invariant is enforced by the test named in brackets (§14).

1. Components are plain data: JSON-serializable, `structuredClone`-able, with no functions, class
   instances, three.js or Rapier objects. [`schema_test.ts`: every field kind round-trips through
   `JSON.parse(JSON.stringify(x))`]
2. Only the World adds or removes Component keys on an Entity object. Entity Component keys are
   `readonly` at the type level. [`world_types_test.ts`]
3. Inside a phase the World's reported state (query membership, `has`, `get`, `isAlive`, the keys on
   Entity objects) changes only at the phase-end flush. [`deferred_changes_test.ts`]
4. Systems in `preTick`/`tick`/`postTick` use only `ctx.dt`, `ctx.time`, `ctx.random`, Resources and
   Component data. They never call `Date.now`, `performance.now` or `Math.random`. The custom lint
   rule `toyart/no-nondeterminism-in-tick` flags these calls inside `defineSystem` objects whose
   `phase` is a Tick phase, and inside bare-function Systems. [lint plugin test]
5. Hot paths do not allocate: iterating declared queries, reading events and input, `simulation.step`
   with no structural changes, render sync and tween stepping. [`query_alloc_test.ts`,
   `input_alloc_test.ts`, `tween_alloc_test.ts` (§14.3); render sync by code review, because it only
   runs in a browser]
6. No frame-phase System writes Component data that Tick-phase Systems read. Derived render state
   (Object3Ds, camera spring state, interpolation slots) lives in `@toyart/render` only.
   [review rule for `packages/render/src/backend/`; `hello.e2e.ts` checks the browser toy moves
   exactly as the headless one]
7. Nothing writes `Object3D.position` except render sync, through `toOriginRelative()` (ADR 0015).
   [code review rule; `render_sync.ts` is the only file that assigns it]
8. Layering: `core` imports no `@toyart/*`, npm or DOM module. `@toyart/engine`'s static import graph
   contains no `three` module and never touches `window`/`document` at module evaluation.
   `@toyart/editor` is only reached through dynamic `import()`. [`layering_test.ts`]
9. Same Seed, same Plugins, same Level and same injected input give bit-identical Component data
   after any number of Ticks, in headless and browser Games. [`determinism_test.ts`]

---

## 2. Packages and file layout

```text
core  <-  style  <-  render
  ^   <-  input        ^
  ^   <-  animation ---+ (may import style; M01 does not need it)
engine -> core, style, input, animation, render       (editor: dynamic import only)
```

`render` and `animation` may import `@toyart/style`, as the stubs' `dependsOn` already declare.
`style` and `input` import only `core`. The middle packages never import each other otherwise.

Every package keeps `mod.ts` as its public surface (re-exports only), puts code in `src/`, and puts a
`*_test.ts` next to every source file that has behaviour. A package's `mod.ts` re-exports every
`export` shown in that package's section of this document (core: the list in §3.13) plus its
`*Info` constant, and nothing else.

> **Implementation note (review fixes).** Two additions to "re-exports only what this document
> shows": every package's `mod.ts` also exports its error catalog (`renderErrors`, `inputErrors`,
> `styleErrors`, `animationErrors`; core already exported `coreErrors`), so sibling packages
> never import another package's `src/` (§11 note). Large files were split along their section
> dividers with the public entry points unchanged: `src/ecs/field_values.ts` keeps `createData`,
> `mergeData`, `validateData`, `equalsData` and `copyData` and delegates to
> `create_field_values.ts`, `merge_field_values.ts`, `validate_field_values.ts`,
> `equals_copy_field_values.ts` and `field_value_helpers.ts`; engine's `create_game.ts` delegates
> to `resolve_options.ts`, `game_handle.ts` (shared and headless handle),
> `browser_game_handle.ts` and `dev/debug_handle.ts`.

### `packages/core/`

```text
mod.ts
src/ecs/type_maps.ts            ComponentTypes, ResourceTypes, EventTypes, *Name types
src/ecs/schema.ts               FieldDef union, field.* builders, FieldsData, Unit, assertNever
src/ecs/field_values.ts         createData, validateData, equalsData, copyData, mergeData
src/ecs/entity.ts               EntityId, Entity, EntityWith, SpawnData, DeepPartial
src/ecs/component.ts            defineComponent, ComponentDefinition, ComponentData
src/ecs/resource.ts             defineResource, ResourceDefinition, ResourceData
src/ecs/world.ts                World interface + implementation (internal createWorld)
src/ecs/query.ts                Query (dense array + id->slot map, swap-remove at flush)
src/ecs/command_queue.ts        deferred structural changes (internal, pooled records)
src/ecs/builtin_components.ts   transform, parent, name, hidden (+ ComponentTypes augmentation)
src/ecs/hierarchy_system.ts     core.hierarchy (postTick)
src/events/event.ts             defineEvent, EventDefinition, EventData
src/events/event_bus.ts         EventBus, EventReader, SystemEvents (per-reader cursors)
src/schedule/phase.ts           PHASES, Phase, TickPhase, FramePhase
src/schedule/system.ts          defineSystem, SystemDefinition, SystemFunction, SystemContext
src/schedule/plugin.ts          definePlugin, Plugin, PluginContext, defineBehavior
src/schedule/registry.ts        RegistryView (+ internal Registry)
src/schedule/scheduler.ts       order resolution, describeSchedule()
src/loop/time.ts                TickTime, FrameTime, TimeControl, timer
src/loop/simulation.ts          createSimulation: World + registry + scheduler + fixed-step loop
src/core_plugin.ts              corePlugin: built-ins, Resources time/floatingOrigin/debugDraw
src/math/vec2.ts vec3.ts quat.ts scalar.ts spring.ts origin.ts
src/random/murmur3.ts           murmur3_x86_32, fmix32
src/random/derive_seed.ts       deriveSeed, Seed, SeedPart
src/random/seeded_random.ts     SeededRandom (xoshiro128**)
src/random/random_vectors.v1.json   shared TS/C# test vectors (§9.5)
src/errors/toyart_error.ts      ToyArtError, ValidationProblem, isToyArtError
src/errors/define_errors.ts     defineErrors, ErrorTemplate
src/errors/did_you_mean.ts      didYouMean
src/errors/core_errors.ts       TAE1xxx catalog
src/log/logger.ts               getLogger, setLogLevel, addLogSink, captureLogs
src/debug/debug_draw.ts         DebugDraw interface + pooled command buffers
src/ecs/query_bench.ts          deno bench (PERF-05)
src/ecs/query_alloc_test.ts     allocation and heap-growth gate (PERF-05, §14.3)
src/ecs/query_iterator.ts       QueryIterator: reused, allocation-free for...of (CI fix, §3.5)
testing.ts                      @toyart/core/testing entry point (test helpers only)
src/testing/allocation_gate.ts  assertNoAllocation, the shared §14.3 procedure (CI fix)
```

### `packages/style/`

```text
mod.ts
src/style_preset.ts             StylePreset and section types (style-system.md + M01 refinements)
src/style_preset_schema.ts      stylePresetFields (core field.*), type-equality check
src/validate_style_preset.ts    validateStylePreset
src/presets/diorama.ts          dioramaPreset
src/resolve_style.ts            resolveStyle (deep merge of overrides)
src/resolve_color.ts            resolveColor
src/style_state.ts              StyleState (Resource "style")
src/style_plugin.ts             createStylePlugin
src/style_errors.ts             TAE4xxx
```

### `packages/input/`

```text
mod.ts
src/input_names.ts              InputActions, InputAxes, ActionName, AxisName, AxisValue
src/bindings.ts                 Binding, KeyCode, parseBinding, bindingDimension
src/default_bindings.ts         defaultInputOptions
src/input_state.ts              Input, GameInput, InjectOptions, getGameInput (edges, latching, injection)
src/devices/device_targets.ts   DeviceTargets, EventTargetLike, GamepadLike
src/devices/keyboard.ts mouse.ts gamepad.ts touch.ts     DOM adapters (no top-level DOM access)
src/devices/touch_controls.ts   on-screen stick and buttons in the Overlay (touchControls option)
src/devices/attach_devices.ts   attachDevices(world, targets) -> detach
src/input_plugin.ts             createInputPlugin (input.poll, input.latch)
src/input_errors.ts             TAE3xxx
src/input_bench.ts              deno bench: input.axis, edges
src/input_alloc_test.ts         allocation gate (§14.3)
```

### `packages/animation/`

```text
mod.ts
src/easing.ts                   EaseName, EASE_NAMES, ease
src/numeric_path.ts             NumericPath type, compilePath (cached accessors)
src/tweens_component.ts         Tweens Component, TweenData
src/tween.ts                    tween, tweenSequence, cancelTweens, TweenOptions
src/tween_finished_event.ts     TweenFinished event
src/tween_system.ts             animation.tweens (postTick)
src/animation_plugin.ts         animationPlugin
src/animation_errors.ts         TAE5xxx
src/tween_bench.ts              deno bench: 1,000 tweens advancing
src/tween_alloc_test.ts         allocation gate (§14.3)
```

### `packages/render/`

```text
mod.ts                          three-free: components, types, toonParamsFromStyle, plugin factory
src/components.ts               Mesh, Camera, Light (+ ComponentTypes augmentation)
src/renderer.ts                 Renderer, RenderStats, CaptureOptions, CapturedPixels, RendererPreference
src/materials/toon_params.ts    ToonParams, toonParamsFromStyle, toonSurfaceFromStyle (pure)
src/camera/three_quarter_pose.ts   threeQuarterPose (pure camera math, headless-testable)
src/lighting/light_params.ts    keyLightDirection, selectNearestLights (pure)
src/culling/layer_culling.ts    LAYER_CULL_DISTANCE, isLayerVisible (pure)
src/quality.ts                  QualitySettings, qualitySettings (pure)
src/encode_png.ts               encodePng (three-free; OffscreenCanvas)
src/render_plugin.ts            createRenderPlugin: components always, Systems in browser Games
src/backend/load_backend.ts     the only dynamic import("three/webgpu") entry
src/backend/create_renderer.ts  WebGPURenderer, forceWebGL fallback, DPR cap, ResizeObserver
src/backend/render_sync.ts      query hooks -> Object3D slots, interpolation, origin offset
src/backend/geometry_cache.ts
src/backend/toon_material.ts    TSL node material + shared uniforms
src/backend/lighting_rig.ts     key/hemisphere/ambient from style, capped point/spot lights
src/backend/camera_rig.ts       three-quarter rig, spring follow, dead zone, look-ahead
src/backend/culling.ts          per-layer distance culling, three.js layers
src/backend/debug_draw_three.ts draws core DebugDraw buffers
src/backend/capture.ts          fixed-size offscreen render, readback, PNG encode
src/render_errors.ts            TAE2xxx
```

### `packages/engine/`

```text
mod.ts                          createGame, defineLevel + curated re-exports (game code imports only this)
src/game_options.ts             BrowserGameOptions, HeadlessGameOptions, Perspective, defaults
src/game.ts                     GameBase, BrowserGame, HeadlessGame, GameInput re-export
src/create_game.ts              overloads + wiring (§8.3)
src/level.ts                    defineLevel, LevelDefinition, LevelContext, loadLevel
src/url_options.ts              ?renderer ?seed ?log ?debug ?automation
src/automation.ts               ToyArtAutomation, createAutomation, window.__toyart
src/dev/debug_overlay.ts        DEV-08 overlay (HTML in the Overlay)
src/engine_errors.ts            TAE9xxx
src/errors_catalog_test.ts      every catalog: unique codes, ranges, docs anchors
src/layering_test.ts            static graph rules (invariant 8)
src/type_maps_test.ts           declaration-merging regression test (§14.2)
testdata/type_maps/workspace_game.ts   valid fixture: augments @toyart/engine, uses every typed API
```

### `apps/sandbox/`

```text
main.ts                         createGame({ container: "#game", perspective: "topDown", plugins: [hello], level: helloLevel })
src/components.ts               Mover, Player, Prop (+ augmentation)
src/events.ts                   PropBumped (+ augmentation)
src/systems.ts                  move, bump, squashOnBump, hop
src/hello_plugin.ts             hello Plugin
src/hello_level.ts              helloLevel
src/hello_level_test.ts         headless tests (§12.5)
e2e/hello.e2e.ts                Playwright (§12.6); not matched by `deno test` globs
e2e/hello.webgpu.e2e.ts         same on ?renderer=webgpu; skipped unless TOYART_E2E_WEBGPU=1
e2e/serve_and_test.ts           task runner: build, vite preview :4173, run e2e (§14.4)
```

### `tools/lint/` (new top-level folder)

```text
no_nondeterminism_in_tick.ts        Deno lint plugin, rule "toyart/no-nondeterminism-in-tick"
no_nondeterminism_in_tick_test.ts   rule test (fixtures inline)
```

The root `deno.json` registers it with `"lint": { "plugins": ["./tools/lint/no_nondeterminism_in_tick.ts"] }`,
and the `fmt`, `lint`, `check` and `test` tasks gain the `tools/` path (§16).

### C# (`server/`)

```text
src/ToyArtEngine.Server/Generation/SeededRandom.cs       xoshiro128**, same API shape as TS
src/ToyArtEngine.Server/Generation/SeedPart.cs
src/ToyArtEngine.Server/Generation/SeedDerivation.cs     DeriveSeed (MurmurHash3_x86_32)
src/ToyArtEngine.Server/Generation/MurmurHash3.cs
src/ToyArtEngine.Server/Diagnostics/ToyArtException.cs
src/ToyArtEngine.Server/Diagnostics/ToyArtErrorCodes.cs
src/ToyArtEngine.Server/Diagnostics/ToyArtLogCategories.cs
tests/ToyArtEngine.Server.Tests/Generation/SeededRandomVectorTests.cs   reads the shared JSON
tests/ToyArtEngine.Server.Tests/Generation/SeedDerivationTests.cs
```

---

## 3. `@toyart/core`

### 3.1 Type maps and the augmentation rule

```ts
// src/ecs/type_maps.ts
/** Component name -> data type. Every package and Game adds entries by declaration merging. */
// deno-lint-ignore no-empty-interface
export interface ComponentTypes {}
/** Resource name -> value type. */
// deno-lint-ignore no-empty-interface
export interface ResourceTypes {}
/** Event name -> payload type. */
// deno-lint-ignore no-empty-interface
export interface EventTypes {}

export type ComponentName = keyof ComponentTypes & string;
export type ResourceName = keyof ResourceTypes & string;
export type EventName = keyof EventTypes & string;
```

Who augments what:

| Code                      | Augments                          | Example                                                                                                                         |
| ------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `@toyart/core` itself     | `declare module "./type_maps.ts"` | `transform`, `parent`, `name`, `hidden`; Resources `time`, `floatingOrigin`, `debugDraw`                                        |
| Engine packages           | `declare module "@toyart/core"`   | render: `mesh`, `camera`, `light`; style: Resource `style`; input: Resource `input`; animation: `tweens`, event `tweenFinished` |
| Game code (incl. sandbox) | `declare module "@toyart/engine"` | `interface ComponentTypes { mover: ComponentData<typeof Mover> }`                                                               |

`@toyart/engine/mod.ts` re-exports the maps with
`export type { ComponentTypes, ResourceTypes, EventTypes } from "@toyart/core"`, and the input maps
the same way from `@toyart/input`. Augmenting `@toyart/engine` merges into the original
declaration. This was checked on day 0 with `deno check` under Deno 2.9.5 / TS 6.0.3, both through
the workspace and through a Client Sync style import map
(`"@toyart/engine": "./.toyart/engine/engine/mod.ts"`). If a future toolchain breaks it, the fallback
is a token overload (`world.query({ with: [Transform, Mover] })`) that changes no Component name and
no JSON shape. The regression test (§14) fails first.

Runtime and type side stay paired:

- A name that is augmented but not registered throws `TAE1001` at runtime, with a did-you-mean hint
  and the fix "add `Mover` to a Plugin's `components`".
- A name that is registered but not augmented is a compile error at every typed use
  (`world.spawn({ mover: ... })`).

> **Implementation note (stream 0).** With TS 6.0.3, augmenting `@toyart/engine` while engine
> packages augment `@toyart/core` (two different re-exporting modules for the same interface) leaves
> files that import the maps directly from `src/ecs/type_maps.ts` with a stale copy of the
> interface, and core's own generic signatures fail with TS2536 (`Type 'K' cannot be used to index
> type 'ComponentTypes'`). Game code still sees fully merged maps. The fix is a rule inside core:
> every core file that uses `ComponentTypes`, `ResourceTypes`, `EventTypes` or the `*Name` types
> imports them with `import type { ... } from "../../mod.ts"`, never from `type_maps.ts` (core's own
> augmentation in `builtin_components.ts`/`core_plugin.ts` still targets `./type_maps.ts`). The
> public API is unchanged. `type_maps_test.ts` catches a regression in both the workspace and the
> Client Sync check. Because every file of one `deno check` run shares one program, the fixture's
> Game names carry a `fixture` prefix (`fixtureMover`, `fixtureBoard`, `fixtureBumped`,
> `fixtureDash`, ...) so they never collide with the sandbox's augmentation, and the TS2353 line is
> `world.spawn({ fixtureMover: { speed: 3 } })` inside a standalone `spawnMover(world: World)` so
> the broken copy fails there regardless of other errors.

> **Implementation note (stream B).** The same TS 6.0.3 effect hits core **test** files: a test that
> augments `declare module "../ecs/type_maps.ts"` makes every engine-package file that augments
> `@toyart/core` (animation's `tweenFinished`, render's `mesh`) fail with TS2345/TS2536 as soon as
> both are in one `deno check` run. Core test files therefore augment `declare module "../../mod.ts"`
> (only `builtin_components.ts` and `core_plugin.ts` keep targeting `./type_maps.ts`), with a
> per-file name prefix (`loopTest*`, `bus*`).

> **Implementation note (stream A).** The ECS tests follow the same rule: `src/ecs/test_world.ts`
> and `resource_test.ts` augment `"../../mod.ts"` with the prefix `ecsTest*`.

> **Implementation note (stream H).** The effect also depends on root order. Within one
> `deno check` program, a root that augments `@toyart/engine` (a re-export of a re-export) placed
> **before** a root that augments core's `mod.ts` drops the later augmentation (reproduced with
> three plain files: `b` re-exports `a`, which re-exports `type_maps`). Deno sorts directory roots,
> so `apps/` (the sandbox augments `@toyart/engine`) sorted before every core and animation test and
> `deno check packages/ apps/ ...` reported about 200 errors in those tests; `packages/` alone is
> clean because `packages/engine/testdata` sorts after core and animation. The `check` task
> therefore checks Game code as its own program: `deno check packages/ protocol/ tools/ && deno check
> apps/` (§16). Games are unaffected: they augment only `@toyart/engine`, and the engine packages'
> own augmentations are dependencies, which TS binds before the roots.

### 3.2 Schemas (CORE-02)

```ts
// src/ecs/schema.ts
/** Plain vectors. World Positions use Vec3 with float64 components. */
export interface Vec2 {
  x: number;
  y: number;
}
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
/** Unit quaternion. Never tweened component-wise. */
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}
/** sRGB hex color "#RRGGBB". */
export type Hex = `#${string}`;
/** A Style Preset palette slot id ("felt-grass") or a Hex. Render resolves it against the active Style Preset. */
export type ColorRef = string;

/** Units shown by the editor inspector and in validation messages. */
export type Unit =
  | "m"
  | "m/s"
  | "m/s2"
  | "deg"
  | "deg/s"
  | "rad"
  | "1/s"
  | "s"
  | "kg"
  | "px"
  | "ratio";

interface FieldBase {
  /** One line shown in the inspector, the catalog and validation errors. */
  readonly doc?: string;
}
export interface NumberField extends FieldBase {
  readonly kind: "number";
  readonly default: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly unit?: Unit;
}
/** Safe integer. */
export interface IntegerField extends FieldBase {
  readonly kind: "integer";
  readonly default: number;
  readonly min?: number;
  readonly max?: number;
}
export interface BooleanField extends FieldBase {
  readonly kind: "boolean";
  readonly default: boolean;
}
export interface StringField extends FieldBase {
  readonly kind: "string";
  readonly default: string;
  readonly maxLength?: number;
}
export interface EnumField<V extends string = string> extends FieldBase {
  readonly kind: "enum";
  readonly values: readonly V[];
  readonly default: V;
}
export interface LiteralField<V extends string | number = string | number> extends FieldBase {
  readonly kind: "literal";
  readonly value: V;
}
/** ColorRef: palette slot id or Hex. */
export interface ColorField extends FieldBase {
  readonly kind: "color";
  readonly default: ColorRef;
}
/** Hex only (Style Preset colors). */
export interface HexField extends FieldBase {
  readonly kind: "hex";
  readonly default: Hex;
}
export interface Vec2Field extends FieldBase {
  readonly kind: "vec2";
  readonly default: Vec2;
  readonly unit?: Unit;
}
export interface Vec3Field extends FieldBase {
  readonly kind: "vec3";
  readonly default: Vec3;
  readonly unit?: Unit;
}
export interface QuatField extends FieldBase {
  readonly kind: "quat";
  readonly default: Quat;
}
/** [min, max] pair with min <= max. */
export interface RangeField extends FieldBase {
  readonly kind: "range";
  readonly default: readonly [number, number];
  readonly min?: number;
  readonly max?: number;
  readonly unit?: Unit;
}
/** Reference to another Entity: `EntityId | null`, default null. Remapped on Level load (M04) and to net ids (M09). */
export interface EntityField extends FieldBase {
  readonly kind: "entity";
}
/** Absolute Tick number for timers and cooldowns; -1 = not set. Survives serialization. */
export interface TickField extends FieldBase {
  readonly kind: "tick";
}
export interface ListField<I extends FieldDef = FieldDef> extends FieldBase {
  readonly kind: "list";
  readonly item: I;
  readonly maxLength: number;
  readonly default: readonly unknown[];
}
export interface ObjectField<F extends Fields = Fields> extends FieldBase {
  readonly kind: "object";
  readonly fields: F;
}
/** String-keyed map. With `keys`, exactly those keys exist. */
export interface RecordField<V extends FieldDef = FieldDef, K extends string = string>
  extends FieldBase {
  readonly kind: "record";
  readonly value: V;
  readonly keys?: readonly K[];
}
/** Tagged union: `{ [tag]: caseName, ...case fields }`. */
export interface VariantField<
  T extends string = string,
  C extends Readonly<Record<string, Fields>> = Readonly<Record<string, Fields>>,
> extends FieldBase {
  readonly kind: "variant";
  readonly tag: T;
  readonly cases: C;
  readonly default: keyof C & string;
}
/** May be absent (`?:` in the data type, omitted in JSON). */
export interface OptionalField<F extends FieldDef = FieldDef> extends FieldBase {
  readonly kind: "optional";
  readonly field: F;
}

/** Every field kind. Closed on purpose: consumers switch on `kind` and end with assertNever. */
export type FieldDef =
  | NumberField
  | IntegerField
  | BooleanField
  | StringField
  | EnumField
  | LiteralField
  | ColorField
  | HexField
  | Vec2Field
  | Vec3Field
  | QuatField
  | RangeField
  | EntityField
  | TickField
  | ListField
  | ObjectField
  | RecordField
  | VariantField
  | OptionalField;

/** A schema: field name -> field definition. */
export type Fields = { readonly [name: string]: FieldDef };

/** TS type of one field's value. (Checked with `deno check` on Deno 2.9.5 against the §14.2 type tests.) */
export type FieldData<F extends FieldDef> = F extends NumberField | IntegerField | TickField
  ? number
  : F extends BooleanField ? boolean
  : F extends EnumField<infer V> ? V
  : F extends LiteralField<infer V> ? V
  : F extends HexField ? Hex
  : F extends StringField | ColorField ? string
  : F extends Vec2Field ? Vec2
  : F extends Vec3Field ? Vec3
  : F extends QuatField ? Quat
  : F extends RangeField ? [number, number]
  : F extends EntityField ? EntityId | null
  : F extends ListField<infer I> ? FieldData<I>[]
  : F extends ObjectField<infer S> ? FieldsData<S>
  : F extends RecordField<infer V, infer K> ? Record<K, FieldData<V>>
  : F extends VariantField<infer T, infer C>
    ? { [N in keyof C & string]: { [P in T]: N } & FieldsData<C[N]> }[keyof C & string]
  : F extends OptionalField<infer I> ? FieldData<I> | undefined
  : never;

type Simplify<T> = { [K in keyof T]: T[K] } & {};
type OptionalKeys<F extends Fields> = {
  [K in keyof F]: F[K] extends OptionalField ? K : never;
}[keyof F];

/**
 * The data type a schema describes: mutable fields, optional fields become `?:`. The
 * `string extends keyof F` guard returns `{ [name: string]: unknown }` for the wide `Fields` type,
 * which prevents TS2589. A schema that should keep its literal type is never annotated `: Fields`;
 * use `satisfies Fields` instead.
 */
export type FieldsData<F extends Fields> = string extends keyof F ? { [name: string]: unknown }
  : Simplify<
    & { -readonly [K in Exclude<keyof F, OptionalKeys<F>>]: FieldData<F[K]> }
    & {
      -readonly [K in OptionalKeys<F>]?: F[K] extends OptionalField<infer I> ? FieldData<I> : never;
    }
  >;

/** Field builders. Each returns a plain, JSON-serializable descriptor with its default filled in. */
export const field: {
  /** Default 0. */
  number(
    options?: {
      default?: number;
      min?: number;
      max?: number;
      step?: number;
      unit?: Unit;
      doc?: string;
    },
  ): NumberField;
  /** Default 0. */
  integer(options?: { default?: number; min?: number; max?: number; doc?: string }): IntegerField;
  /** Default false. */
  boolean(options?: { default?: boolean; doc?: string }): BooleanField;
  /** Default "". */
  string(options?: { default?: string; maxLength?: number; doc?: string }): StringField;
  /** Default: the first value. */
  enum<const V extends string>(
    values: readonly [V, ...V[]],
    options?: { default?: V; doc?: string },
  ): EnumField<V>;
  literal<const V extends string | number>(value: V, options?: { doc?: string }): LiteralField<V>;
  /** Default "cream". */
  color(options?: { default?: ColorRef; doc?: string }): ColorField;
  /** Default "#000000". */
  hex(options?: { default?: Hex; doc?: string }): HexField;
  /** Default {0,0}. */
  vec2(options?: { default?: Vec2; unit?: Unit; doc?: string }): Vec2Field;
  /** Default {0,0,0}. */
  vec3(options?: { default?: Vec3; unit?: Unit; doc?: string }): Vec3Field;
  /** Default identity. */
  quat(options?: { default?: Quat; doc?: string }): QuatField;
  /** Default [0, 0]. */
  range(
    options?: {
      default?: readonly [number, number];
      min?: number;
      max?: number;
      unit?: Unit;
      doc?: string;
    },
  ): RangeField;
  /** Always defaults to null. */
  entity(options?: { doc?: string }): EntityField;
  /** Always defaults to -1. */
  tick(options?: { doc?: string }): TickField;
  /** Default []. */
  list<const I extends FieldDef>(
    item: I,
    options: { maxLength: number; default?: readonly FieldData<I>[]; doc?: string },
  ): ListField<I>;
  object<const F extends Fields>(fields: F, options?: { doc?: string }): ObjectField<F>;
  /** Default {} (or every key in `keys` with the value default). */
  record<const V extends FieldDef, const K extends string = string>(
    value: V,
    options?: { keys?: readonly K[]; doc?: string },
  ): RecordField<V, K>;
  variant<const T extends string, const C extends Readonly<Record<string, Fields>>>(
    tag: T,
    cases: C,
    options: { default: keyof C & string; doc?: string },
  ): VariantField<T, C>;
  /** Default: absent. */
  optional<const F extends FieldDef>(inner: F): OptionalField<F>;
};

/** Exhaustiveness helper for `switch (field.kind)` and other closed unions. */
export function assertNever(value: never): never;
```

`field.*` builders validate their own options eagerly. A default outside `min`/`max`, an empty
`enum`, or a negative `maxLength` throws `TAE1005` naming the field path.

> **Implementation note (stream 0).** The skeleton's `field.*`, `defineComponent`,
> `defineResource`, `defineEvent`, `defineSystem`, `definePlugin` and `defineBehavior` build their
> plain descriptors for real (module-level definitions such as `Transform`, `Mesh` and `Tweens` must
> evaluate at import), but do not validate yet; streams A and B add the TAE1004/TAE1005 checks.
> The builder object's type is exported from `schema.ts` as `FieldBuilders` (not re-exported by
> `mod.ts`).

Validation rules (`validateData`), one problem per violation. All problems are collected:

| Kind            | Valid value                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| number          | finite; within `min`/`max`                                                                              |
| integer         | `Number.isSafeInteger`; within `min`/`max`                                                              |
| tick            | safe integer >= -1                                                                                      |
| boolean, string | `typeof`; string length <= `maxLength`                                                                  |
| enum, literal   | one of `values` / equal to `value`                                                                      |
| color           | `/^#[0-9A-Fa-f]{6}$/` or a slot id `/^[a-z][a-z0-9-]*$/` (slot existence is checked by render)          |
| hex             | `/^#[0-9A-Fa-f]{6}$/`                                                                                   |
| vec2, vec3      | object with finite `x`, `y` (`z`)                                                                       |
| quat            | finite components, `abs(length - 1) <= 1e-3`                                                            |
| range           | `[a, b]`, finite, `a <= b`, within `min`/`max`                                                          |
| entity          | `null` or a positive safe integer (liveness is not checked)                                             |
| list            | array, length <= `maxLength`, every item valid                                                          |
| object          | every declared field valid; an unknown key is a problem: `unknown field "sped" (did you mean "speed"?)` |
| record          | every value valid; with `keys`, no missing or extra keys                                                |
| variant         | `tag` names a case; that case's fields valid                                                            |
| optional        | `undefined` (absent) or valid inner value                                                               |

```ts
// src/ecs/field_values.ts
/** Full data from a partial init: schema defaults fill everything missing. Allocates fresh objects (setup-time). */
export function createData<F extends Fields>(
  fields: F,
  init?: DeepPartial<FieldsData<F>>,
): FieldsData<F>;
/** Deep-merge a partial patch into existing data in place (automation `set`, Level overrides). */
export function mergeData<F extends Fields>(
  fields: F,
  target: FieldsData<F>,
  patch: DeepPartial<FieldsData<F>>,
): void;
/** Every problem in `value`; `path` prefixes problem paths ("entities[3].mesh"). Never throws. */
export function validateData(fields: Fields, value: unknown, path?: string): ValidationProblem[];
/** Schema-driven deep equality. Allocation-free. */
export function equalsData<F extends Fields>(
  fields: F,
  a: FieldsData<F>,
  b: FieldsData<F>,
): boolean;
/** Schema-driven deep copy into an existing object of the same schema. Allocation-free except for list growth. */
export function copyData<F extends Fields>(
  fields: F,
  from: FieldsData<F>,
  into: FieldsData<F>,
): void;
```

> **Implementation notes (stream A).**
>
> - `FieldData` guards the wide case in its list, record and optional branches
>   (`FieldDef extends I ? unknown : FieldData<I>`). Without it, a contextual type such as the
>   `default` of `field.list(field.vec2(), { maxLength: 4, default: [{ x: 1, y: 1 }] })` evaluates
>   `FieldData<FieldDef>`, which recurses forever through `ListField<FieldDef>` (TS2589). Concrete
>   schemas infer exactly the types above.
> - A builder does not know the key it will be stored under, so its TAE1005 names the builder
>   (`Field "field.number()": ...`). `defineComponent` checks the whole schema again with full paths
>   (`Field "gauge.level": ...`), which also catches hand-written descriptors. The internal helper
>   `checkFields(fields, prefix)` in `src/ecs/field_definitions.ts` is available to `defineEvent`.
>   `defineComponent` and `defineResource` check names (TAE1004) with `src/ecs/names.ts`.
> - `createData` keeps keys the schema does not declare (deep-copied) so that `validateData` can
>   report `unknown field "sped"`; with validation off they stay on the data. Values of the wrong
>   shape are kept as given for the same reason.
> - `mergeData` skips `undefined` patch values, so it never removes an optional field. A patch that
>   names a different variant case replaces the variant value; lists and ranges are replaced whole.

### 3.3 Components and Entities (CORE-01)

```ts
// src/ecs/component.ts
/** A Component definition: a pure value. It is registered per Game through a Plugin. */
export interface ComponentDefinition<N extends string = string, F extends Fields = Fields> {
  readonly kind: "component";
  /** camelCase, unique per Game, never "id". The key on Entity objects and in Level JSON. */
  readonly name: N;
  /** One sentence: what the Component means. Shown in the editor, the catalog and errors. */
  readonly doc: string;
  readonly fields: F;
}

/**
 * Define a Component. `fields: {}` defines a tag Component (data type `{}`).
 * Throws TAE1004 for an invalid name and TAE1005 for an invalid field definition.
 */
export function defineComponent<const N extends string, const F extends Fields>(
  name: N,
  options: { readonly doc: string; readonly fields: F },
): ComponentDefinition<N, F>;

/** Data type of a Component definition: `ComponentData<typeof Mover>`. */
export type ComponentData<D extends ComponentDefinition> = FieldsData<D["fields"]>;
```

```ts
// src/ecs/entity.ts
declare const entityIdBrand: unique symbol;
/** In-memory identity of an Entity in one World: positive, assigned in spawn order from 1, never reused. */
export type EntityId = number & { readonly [entityIdBrand]: true };

/** An Entity: its id plus whichever Components it has. A plain object; print it to see the whole truth. */
export type Entity =
  & { readonly id: EntityId }
  & { readonly [K in ComponentName]?: ComponentTypes[K] };

/** An Entity known to have Components `K`. */
export type EntityWith<K extends ComponentName> = Entity & { readonly [P in K]: ComponentTypes[P] };

/** Deep partial. Primitives and branded ids stay atomic; arrays are replaced whole. */
export type DeepPartial<T> = T extends
  string | number | boolean | bigint | symbol | null | undefined ? T
  : T extends readonly unknown[] ? T
  : { [K in keyof T]?: DeepPartial<T[K]> };

/**
 * Input to `world.spawn` and the exact shape of one Entity in a Level (and later Level/Prefab JSON, M04).
 * Each Component may be partial at any depth: `transform: { position: { y: -0.3 } }`.
 */
export type SpawnData = { readonly [K in ComponentName]?: DeepPartial<ComponentTypes[K]> };
```

Component keys are `readonly` on Entities (`e.transform = {...}` is a compile error). The fields
inside stay mutable (`e.transform.position.x += 1`).

### 3.4 World and structural changes (CORE-01, CORE-11, CORE-14)

```ts
// src/ecs/world.ts
/** Reject keys of `D` that are not registered Component names (excess-key check for generic spawn). */
type OnlyComponents<D> = D & { readonly [K in Exclude<keyof D, ComponentName>]: never };

/** The ECS container. Created by createSimulation (engine: createGame). */
export interface World {
  /** The Game Seed. Every derived Seed starts here. */
  readonly seed: Seed;
  /** Everything registered, with schemas (editor, catalog, automation). */
  readonly registry: RegistryView;
  /** Emit events and create external readers (tests, tools). Systems use ctx.events. */
  readonly events: EventBus;
  /** The phase currently running, or null outside phases. */
  readonly phase: Phase | null;
  /** True inside a phase: structural changes are queued until the phase-end flush. */
  readonly isDeferring: boolean;
  /** Number of live Entities (pending spawns excluded). */
  readonly size: number;
  /** Live Entities in an unordered dense array. Do not mutate; do not keep across phases. */
  readonly entities: readonly Entity[];

  /**
   * Create an Entity. Copies `data` deeply and fills schema defaults; with validation on, validates and
   * throws one TAE1003 listing every problem. Unknown Component names throw TAE1001 (always checked).
   * Inside a phase the Entity is pending until the flush (see the table below).
   */
  spawn<const D extends SpawnData>(data: OnlyComponents<D>): EntityWith<keyof D & ComponentName>;
  /**
   * Despawn an Entity and, in the same flush, every Entity whose `parent.entity` points at it
   * (recursively, parent first, then children in ascending id order). Despawning twice is a no-op.
   */
  despawn(entity: Entity): void;
  /** Add a Component (schema defaults fill missing fields), or replace its data if present. TAE1002 if not alive. */
  add<K extends ComponentName>(
    entity: Entity,
    name: K,
    data?: DeepPartial<ComponentTypes[K]>,
  ): void;
  /**
   * The Entity's Component data, adding the Component first (defaults merged with `init`) if it is
   * missing. Inside a phase a missing Component is queued like `add`, and the returned object is the
   * one the flush attaches: later `ensure` calls for the same Entity and name before the flush return
   * that same pending object, and writes to it are kept. Use it to append to list-like Components
   * (`tween()` does). TAE1002 if not alive.
   */
  ensure<K extends ComponentName>(
    entity: Entity,
    name: K,
    init?: DeepPartial<ComponentTypes[K]>,
  ): ComponentTypes[K];
  /** Remove a Component. Removing a missing Component does nothing. TAE1002 if not alive. */
  remove(entity: Entity, name: ComponentName): void;
  /** Type guard: does the Entity currently have this Component (as the World reports it)? */
  has<K extends ComponentName>(entity: Entity, name: K): entity is EntityWith<K>;
  /** The live Entity with this id, or undefined. */
  get(id: EntityId): Entity | undefined;
  /** True from the flush that spawned it until the flush that despawned it. */
  isAlive(entity: Entity): boolean;
  /** The live Entity whose `name.value` equals `name` (lowest id if several). Linear scan: setup code only. */
  findByName(name: string): Entity | undefined;
  /** A cached Query. The same spec (in any name order) returns the same Query. Setup code; Systems declare queries. */
  query<const W extends ComponentName>(spec: QuerySpec<W>): Query<W>;
  /** A registered Resource (Map lookup, no allocation). Unknown names throw TAE1202 with did-you-mean. */
  resource<N extends ResourceName>(name: N): ResourceTypes[N];
  /** Apply queued structural changes now. Only legal outside Systems; the scheduler calls it at phase end. */
  flush(): void;
}
```

The one structural-change rule:

| Call           | Outside a phase (setup, tests, automation)                              | Inside a phase                                                                                                                                    |
| -------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `spawn(data)`  | Entity is live at once; query `onEntityAdded` hooks run inside `spawn`. | Returns a **pending** Entity: it has its `id` and data, but no query contains it, and `get`/`isAlive`/`findByName` do not see it until the flush. |
| `add(e, n, d)` | Key added at once; hooks run.                                           | Queued. The key appears, `has` turns true and membership changes at the flush.                                                                    |
| `ensure(e, n)` | Present: returns the data. Missing: like `add`, then returns the data.  | Present: returns the data. Missing: queues one add and returns its pending data object (the same object on every call until the flush).           |
| `remove(e, n)` | `onEntityRemoved` hooks run (data readable), then the key is deleted.   | Queued. The key, `has` and membership stay until the flush.                                                                                       |
| `despawn(e)`   | Removed hooks run, then the Entity leaves the World.                    | Queued. The Entity stays alive and in its queries until the flush.                                                                                |
| field writes   | Immediate.                                                              | Immediate. Field writes are never deferred.                                                                                                       |

Flush semantics:

1. The scheduler flushes after **every phase run**: after `input`, after each Tick's `preTick`,
   `tick` and `postTick` separately, and after each frame phase.
2. Queued commands apply in FIFO order. For each command, `onEntityRemoved` hooks run before data
   leaves and `onEntityAdded` hooks run after data arrives. Hooks for one command run in query
   creation order.
3. Structural changes made by hooks are queued and applied in the next round of the same flush. If
   more than 16 rounds are needed, the flush throws `TAE1007` (runaway hook cascade). Outside phases,
   the same cap applies to the nesting depth of immediate changes made by hooks.
4. `add` on a pending Entity is queued after its spawn and works. `add` or `remove` on an Entity whose
   despawn has already been **flushed** throws `TAE1002`.
5. Replacing an existing Component (`add` again) keeps query membership and runs no hooks. Render
   picks up the new data by comparing values each Frame.

> **Implementation notes (stream A).**
>
> - Internal World API for the loop (`src/ecs/world.ts`, not exported by `mod.ts`):
>   `createWorld({ seed, registry, events?, validate?, resources? }): WorldInternals`. The World
>   creates `resources` in the given order, each `create(world)` once. `WorldInternals` adds
>   `beginPhase(phase)` (TAE1110 if already inside one), `endPhase()` (the phase-end flush, still
>   inside the phase, then `phase = null`, also when the flush throws), `setResource(name, value)`
>   and `setEvents(bus)`. The public `world.flush()` throws TAE1110 inside a phase, so only
>   `endPhase` flushes there.
> - A pending Entity (spawned inside a phase) carries its spawn data, and `has(pending, name)`
>   reports those keys; `get`, `isAlive`, `findByName`, `size`, `entities` and queries do not see
>   it until the flush. `ensure` on it returns that data.
> - FIFO is literal: a spawn and a despawn of the same Entity queued in one phase run the added
>   hooks, then the removed hooks, at the flush. Commands for an Entity whose despawn was applied
>   earlier in the same flush are skipped; TAE1002 is for calls made after a despawn was flushed.
> - World methods identify an Entity by its object: a different object with the same id is not
>   alive (TAE1002 for `add`/`remove`/`ensure`, `false` from `has`/`isAlive`). A despawned Entity
>   object keeps its Component keys, so its data stays readable.
> - Spawn data keys whose value is `undefined` are ignored. A spawn that throws (TAE1001/TAE1003)
>   uses up no id. The TAE1007 cap counts the outermost immediate change as depth 1 outside phases,
>   and the commands queued before the flush as round 1 inside phases; depth or round 17 throws.
>   After TAE1007 or an error in a hook, the commands not applied yet are dropped (their spawns
>   never happen) and the World stays usable.
>
> **Implementation note (review fixes).** An Entity leaves a Query **before** that Query's
> `onEntityRemoved` hooks run (its Component keys stay until afterwards, so the hooks still read
> the data, but `query.has(entity)` is already false). Outside phases this keeps a hook that removes
> a sibling Component (`if (world.has(e, "b")) world.remove(e, "b")`) from re-entering itself until
> TAE1007. While a despawn runs its removed hooks, the Entity has left every Query; Component
> changes those hooks make to it touch only its data (no membership change, no hooks).

### 3.5 Queries (CORE-03)

```ts
// src/ecs/query.ts
/** Entities having every `with` Component and none of the `without` Components. */
export interface QuerySpec<W extends ComponentName = ComponentName> {
  readonly with: readonly W[];
  readonly without?: readonly ComponentName[];
}

export type Unsubscribe = () => void;

/** A live, cached result set. Iteration never allocates; membership changes only at flushes. */
export interface Query<K extends ComponentName> extends Iterable<EntityWith<K>> {
  /** Canonical key, e.g. "mesh,transform!hidden" (names sorted). */
  readonly key: string;
  /**
   * Current members, dense. Unordered: the order is deterministic for a given sequence of operations
   * but changes when members leave (swap-remove). Never pick a specific Entity by position.
   */
  readonly entities: readonly EntityWith<K>[];
  readonly size: number;
  /** The only member, undefined if empty, throws TAE1008 if there are several (for singletons like the Player). */
  single(): EntityWith<K> | undefined;
  has(entity: Entity): boolean;
  /**
   * Runs `callback` when an Entity starts matching: at the flush inside a phase, at once outside.
   * `existing: "call"` (default) also calls it now for every current member, so derived state never
   * misses Entities that existed before subscribing.
   */
  onEntityAdded(
    callback: (entity: EntityWith<K>) => void,
    options?: { readonly existing?: "call" | "skip" },
  ): Unsubscribe;
  /** Runs `callback` when an Entity stops matching or is despawned. Its Component data is still readable. */
  onEntityRemoved(callback: (entity: EntityWith<K>) => void): Unsubscribe;
}
```

`Query[Symbol.iterator]` returns `entities[Symbol.iterator]()`. A probe on Deno 2.9.5 showed that
`for...of` over the dense array and an index loop both allocate nothing once optimized. Both are
covered by the PERF-05 allocation test.

> **Implementation note (CI fix).** Not true on every optimization path: in about one process in
> 40, V8 does not inline the hand-off to the array iterator, and `for...of` then allocates one
> `{ value, done }` object per Entity (~32 bytes per Entity per step in the 10,000-Entity gate).
> `Query[Symbol.iterator]` now returns a `QueryIterator` (`src/ecs/query_iterator.ts`) that
> reuses one result object; the Query keeps finished iterators in a free list, so nested loops over
> the same Query work and allocate only the first time they nest deeper. An iterator returns to the
> list when it reports `done` or when a loop exits early (`return()`); it must not be used after
> that. `QueryIterator` extends the built-in `Iterator`, so iterator helpers keep working, and the
> `Query` doc states the rules (reused result object; outside a phase, membership changes at once,
> so loop over `[...query.entities]` when changing it). 0 failures in 120 gate processes afterwards.

### 3.6 Resources (CORE-11)

```ts
// src/ecs/resource.ts
/** A World singleton (not an Entity): config, input state, time, active style. */
export interface ResourceDefinition<N extends string = string, T = unknown> {
  readonly kind: "resource";
  readonly name: N;
  readonly doc: string;
  /** Builds the value once per World (never share module-level state between Games). */
  readonly create: (world: World) => T;
}
export function defineResource<const N extends string, T>(
  name: N,
  options: { readonly doc: string; readonly create: (world: World) => T },
): ResourceDefinition<N, T>;
/** Value type of a Resource definition: `ResourceData<typeof Board>`. */
export type ResourceData<D> = D extends ResourceDefinition<string, infer T> ? T : never;
```

Resources are created after the registry freezes, in registration order. A Resource object is
stable for the World's lifetime: consumers may keep a reference.

### 3.7 Events (CORE-07)

```ts
// src/events/event.ts
export interface EventDefinition<N extends string = string, F extends Fields = Fields> {
  readonly kind: "event";
  readonly name: N;
  readonly doc: string;
  /** Payload schema: events stay plain data that can be logged, recorded and (M09) replicated. */
  readonly fields: F;
}
export function defineEvent<const N extends string, const F extends Fields>(
  name: N,
  options: { readonly doc: string; readonly fields: F },
): EventDefinition<N, F>;
/** Payload type: `EventData<typeof PropBumped>`. */
export type EventData<D extends EventDefinition> = FieldsData<D["fields"]>;
```

```ts
// src/events/event_bus.ts
/** World-level event access (world.events, game.events). */
export interface EventBus {
  /** Queue an event. Unknown names throw TAE1204. With validation on, the payload is validated (TAE1003). */
  emit<N extends EventName>(name: N, payload: EventTypes[N]): void;
  /** An external reader (tests, tools) with its own cursor, starting after the newest event. Dispose it. */
  reader<N extends EventName>(name: N): EventReader<N>;
}
export interface EventReader<N extends EventName> {
  /** Events not yet seen by this reader, oldest first. The array is reused until the next read. */
  read(): readonly EventTypes[N][];
  dispose(): void;
}
/** ctx.events: reads are limited to the System's declared `reads`; any registered event may be emitted. */
export interface SystemEvents<R extends EventName> {
  /** Events of this type the System has not seen yet, oldest first. Reused array: valid until the System returns. */
  read<N extends R>(name: N): readonly EventTypes[N][];
  emit<N extends EventName>(name: N, payload: EventTypes[N]): void;
}
```

Delivery semantics:

- **Readers.** Every System that lists an event in `reads` gets one cursor for it at schedule
  resolution. A cursor starts at the first event emitted after the Game was created. External
  readers start at creation. `read` of an undeclared name throws `TAE1108`, naming the System and the
  fix "add it to `reads`".
- **Exactly once.** Each read returns every event emitted since that reader's previous read,
  wherever it was emitted (earlier Systems in the same phase run, earlier phases, earlier Ticks or
  Frames), and moves the cursor to the newest event. An event emitted after the reader ran (by a
  later System, or by the reader itself) is returned by the reader's next run. Example: `bump`
  (tick) emits `propBumped`; `squashOnBump` (postTick) reads it in the same Tick. That holds however
  many Ticks a Frame runs (0 to 5) and while paused. Calling `read` twice in one run returns an empty
  list the second time.
- **Retention.** An event is freed once every cursor for its type has passed it. An event with no
  readers is dropped at emit (still logged at `debug` under category `events`). `describeSchedule()`
  lists emitted-but-unread event types.
- **Cap.** Each type keeps at most `maxEventBacklog` (default 1024) unread events. On overflow the
  oldest are dropped, lagging cursors skip them, and `TAE1109` is logged once per type per Game.
- **Allocation.** `emit` stores the caller's payload object (one allocation by the caller, by design).
  Per-Entity, per-Tick signals belong in Component fields, not events.

> **Implementation note (stream B).** Each event type is a ring buffer of `maxEventBacklog` slots
> numbered by a running sequence number; a cursor stores the next number it has not seen. A read
> with nothing new returns a shared frozen empty array (no allocation); otherwise the reader's own
> reused array. Payloads are validated even when nobody reads the type. "`describeSchedule()` lists
> emitted-but-unread event types" is implemented as one extra paragraph after the table (a blank
> line, then `events emitted with no reader: a, b`), present only when some type was emitted while
> it had no reader at all, so the table itself stays exactly as specified.

### 3.8 Phases, Systems, Plugins, Behaviors and the registry (CORE-04, CORE-08)

```ts
// src/schedule/phase.ts
export const PHASES = [
  "input",
  "preTick",
  "tick",
  "postTick",
  "preRender",
  "render",
  "postRender",
] as const;
export type Phase = typeof PHASES[number];
/** Run 0..maxCatchUpTicks times per Frame at the fixed Tick rate. */
export type TickPhase = "preTick" | "tick" | "postTick";
/** Run once per Frame. */
export type FramePhase = Exclude<Phase, TickPhase>;
```

```ts
// src/schedule/system.ts
export type QuerySpecs = { readonly [name: string]: QuerySpec };
export type QueriesOf<Q extends QuerySpecs> = {
  readonly [N in keyof Q]: Q[N] extends QuerySpec<infer W> ? Query<W> : never;
};

/** What a System gets besides the World. One object per System, created once and updated in place. */
export interface SystemContext<
  P extends Phase = Phase,
  Q extends QuerySpecs = QuerySpecs,
  R extends EventName = never,
> {
  /** Full System name, "hello.move". */
  readonly name: string;
  readonly phase: P;
  /** Phase-typed: TickTime in Tick phases (no alpha), FrameTime in frame phases. */
  readonly time: P extends TickPhase ? TickTime : FrameTime;
  /** Seconds to integrate: fixedDelta in Tick phases, scaled Frame delta in frame phases (0 while paused). Same as time.delta. */
  readonly dt: number;
  /** The declared queries, resolved once at schedule resolution. */
  readonly queries: QueriesOf<Q>;
  readonly events: SystemEvents<R>;
  /** Deterministic stream for this System: new SeededRandom(deriveSeed(world.seed, "system", name)). */
  readonly random: SeededRandom;
  /** Logger whose category is the Plugin name. */
  readonly log: Logger;
  /** Immediate-mode debug shapes (no-op when debug drawing is off). */
  readonly debug: DebugDraw;
}

/** A bare-function System: runs in `tick`, declares nothing. */
export type SystemFunction = (world: World, ctx: SystemContext<"tick", {}, never>) => void;

export interface SystemDefinition<
  P extends Phase = Phase,
  Q extends QuerySpecs = QuerySpecs,
  R extends EventName = never,
> {
  readonly kind: "system";
  /** Default "tick". */
  readonly phase: P;
  readonly doc?: string;
  readonly queries?: Q;
  /** Event types this System reads with ctx.events.read. */
  readonly reads?: readonly R[];
  /** Ordering references (same phase only), resolved as described below. */
  readonly after?: readonly string[];
  readonly before?: readonly string[];
  /** Ordering groups other Plugins can target ("physics", "netReceive"): camelCase, no dots. */
  readonly labels?: readonly string[];
  /** The System: a plain function. Must not allocate per call in hot paths. */
  run(world: World, ctx: SystemContext<P, Q, R>): void;
}

/** Identity helper that keeps the literal phase, query and event types for inference. */
export function defineSystem<
  const P extends Phase = "tick",
  const Q extends QuerySpecs = {},
  const R extends EventName = never,
>(
  definition: Omit<SystemDefinition<P, Q, R>, "kind" | "phase"> & { readonly phase?: P },
): SystemDefinition<P, Q, R>;
```

```ts
// src/schedule/plugin.ts
export interface PluginContext {
  readonly registry: RegistryView;
  /** Category = the Plugin name. */
  readonly log: Logger;
  /** new SeededRandom(deriveSeed(world.seed, "plugin", pluginName)). */
  readonly random: SeededRandom;
}

/** A Game Developer's Component (+ Systems) that the editor can attach by name. Its name is the Component's name. */
export interface BehaviorDefinition {
  readonly kind: "behavior";
  readonly component: ComponentDefinition;
  readonly systems: Readonly<Record<string, SystemFunction | AnySystemDefinition>>;
  readonly doc: string;
}
export function defineBehavior(definition: {
  readonly component: ComponentDefinition;
  readonly systems?: Readonly<Record<string, SystemFunction | AnySystemDefinition>>;
  readonly doc?: string;
}): BehaviorDefinition;

// deno-lint-ignore no-explicit-any
export type AnySystemDefinition = SystemDefinition<any, any, EventName>;

/** A bundle of registrations: the only way to register anything. */
export interface Plugin {
  readonly kind: "plugin";
  /** camelCase, no dots, unique per Game ("hello", "render"). */
  readonly name: string;
  readonly doc: string;
  /** Plugins registered before this one (deduplicated by object identity). */
  readonly plugins: readonly Plugin[];
  readonly components: readonly ComponentDefinition[];
  readonly resources: readonly ResourceDefinition[];
  readonly events: readonly EventDefinition[];
  readonly behaviors: readonly BehaviorDefinition[];
  /** Key = short System name (camelCase, no dots). Full name = "<plugin>.<key>". */
  readonly systems: Readonly<Record<string, SystemFunction | AnySystemDefinition>>;
  /**
   * Runs once after every Plugin registered and every Resource exists, outside phases, in Plugin
   * registration order. May return a disposer; disposers run in reverse order on dispose/stop.
   */
  readonly setup?: (world: World, ctx: PluginContext) => void | (() => void);
}
export function definePlugin(definition: {
  readonly name: string;
  readonly doc?: string;
  readonly plugins?: readonly Plugin[];
  readonly components?: readonly ComponentDefinition[];
  readonly resources?: readonly ResourceDefinition[];
  readonly events?: readonly EventDefinition[];
  readonly behaviors?: readonly BehaviorDefinition[];
  readonly systems?: Readonly<Record<string, SystemFunction | AnySystemDefinition>>;
  readonly setup?: Plugin["setup"];
}): Plugin;
```

> **Implementation note (stream 0).** `AnySystemDefinition` uses `EventName` instead of `any` for the
> reads parameter: `any` does not satisfy `R extends EventName` while no event is registered in the
> program (`EventName` is `never`, for example when core is checked alone). Every concrete
> `SystemDefinition<P, Q, R>` is still assignable to it.

```ts
// src/schedule/registry.ts
export interface RegisteredComponent {
  readonly name: ComponentName;
  readonly plugin: string;
  readonly doc: string;
  readonly fields: Fields;
  /** True when registered through a Behavior (the editor may attach it by name). */
  readonly behavior: boolean;
}
export interface RegisteredSystem {
  readonly name: string;
  readonly plugin: string;
  readonly phase: Phase;
  readonly doc?: string;
  readonly labels: readonly string[];
  readonly reads: readonly string[];
  readonly queries: readonly string[];
  readonly enabled: boolean;
}
/** Read-only view of everything registered: drives the editor (M08), the catalog (DEV-14) and automation. */
export interface RegistryView {
  plugins(): readonly { readonly name: string; readonly doc: string }[];
  components(): readonly RegisteredComponent[];
  component(name: string): RegisteredComponent | undefined;
  resources(): readonly { readonly name: string; readonly plugin: string; readonly doc: string }[];
  events(): readonly {
    readonly name: string;
    readonly plugin: string;
    readonly doc: string;
    readonly fields: Fields;
  }[];
  behaviors(): readonly {
    readonly name: string;
    readonly plugin: string;
    readonly systems: readonly string[];
  }[];
  /** In resolved execution order. */
  systems(): readonly RegisteredSystem[];
  /** "Did you mean" candidates (edit distance <= 2, at most 3). */
  similarNames(
    kind: "component" | "resource" | "event" | "system",
    name: string,
  ): readonly string[];
}
```

Registration rules:

- Order: `corePlugin`, then the engine Plugins (`style`, `input`, `animation`, `render`, `engine`),
  then `options.plugins` in array order. Each Plugin's `plugins` are registered depth-first before
  it. The same Plugin object twice is ignored. Two different objects with the same name throw
  `TAE1201`.
- Names: Plugins, Components, Resources, Events and System keys match `/^[a-z][a-zA-Z0-9]*$/`. A
  Component may not be named `id`. Violations throw `TAE1004`. Each kind is its own namespace. A
  duplicate within a kind throws `TAE1201`, naming both Plugins. Labels follow the same name rule.
  A label may not equal the short name (key) of any registered System (`TAE1201`), so a short-name
  reference in `after`/`before` is never shadowed by a label.
- A Behavior registers its Component (`behavior: true`) and its Systems, prefixed with the owning
  Plugin's name.
- The registry **freezes** when `createSimulation` returns. Any later registration throws `TAE1203`.

Ordering algorithm (per phase, deterministic):

1. Resolve each `after`/`before` reference in this order:
   - an exact full System name (`"render.sync"`);
   - an exact label (all members in the same phase; a label with no members is allowed, so M01 can
     write `after: ["physicsWriteback"]` before M02 exists);
   - a short name of a System in the same Plugin (`"move"`).
     Anything else throws `TAE1102` with did-you-mean. A full name that resolves to a System in a
     different phase throws `TAE1103`.
2. Build edges (`a after b` means `b → a`) and run Kahn's algorithm. The ready set is ordered by
   registration index (Plugin order, then key insertion order). A cycle throws `TAE1101` listing the
   cycle.
3. `describeSchedule()` / `game.printSystems()` returns exactly this table format. A test asserts it
   character for character:

```text
phase       #  system               plugin     after / before
input       1  input.poll           input
preTick     1  input.latch          input
tick        1  hello.move           hello
tick        2  hello.bump           hello      after hello.move
postTick    1  hello.squashOnBump   hello      before animation.tweens
```

Format rules (the test asserts them):

- Rows are ordered by phase (`PHASES` order), then by resolved position; `#` restarts at 1 per phase.
- Each column except the last is as wide as its widest cell (header included) plus two spaces, with
  minimum widths `phase` 12, `#` 3, `system` 21 and `plugin` 11. Cells are left-aligned.
- The last column is `after <refs>`, `before <refs>`, or `after <refs>, before <refs>`, where
  `<refs>` are the declared references joined by `", "`. A System or short name is printed as the
  full System name; a label is printed as the label (also when it has no members yet).
- Trailing spaces are trimmed; lines end with `\n`, including the last.

System error policy (`onSystemError`):

| Policy    | Default for | Behaviour                                                                                                                                                                        |
| --------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `"throw"` | headless    | The error is wrapped as `TAE1107` (details: `system`, `phase`, `tick`, `cause`) and thrown out of `step`/`advance`/`frame`. The current phase's queue is still flushed first.    |
| `"pause"` | browser     | `TAE1107` is logged once; the failing System is disabled (`enabled: false`); the Game is paused; the rest of the phase runs. Re-enable with `game.setSystemEnabled(name, true)`. |
| `"log"`   | (opt-in)    | `TAE1107` is logged (rate-limited to once per second per System); nothing else changes.                                                                                          |

> **Implementation note (stream B).** Choices the text leaves open, now fixed:
>
> - **"A label with no members".** Resolution order is: exact full name; a label declared by any
>   registered System (its members in the same phase, possibly none); short name of a System in the
>   same Plugin; one of the reserved engine labels `netReceive`, `physics`, `physicsWriteback`,
>   `animation`, `netSend`, `transformHierarchy` (members none yet); otherwise TAE1102. Without the
>   reserved list every typo would silently become an empty label. A short name that resolves to a
>   System in another phase also throws TAE1103. A System naming itself (full or short name) is a
>   one-System cycle (TAE1101, `["a.x", "a.x"]`); a member of a label ordering against that label
>   gets no self edge. TAE1101 lists the cycle in execution order, starting at the System registered
>   first and repeating it at the end.
> - **Registration.** Within one Plugin its own `systems` register before each Behavior's Systems
>   (this is the tie-break order). `definePlugin` already throws TAE1004 for the Plugin name and System
>   keys; the registry checks everything again (hand-built objects). `RegisteredSystem.queries` lists
>   the declared query names (`["movers"]`). `reads` naming no registered event throws TAE1204 when
>   the registry freezes.
> - **Error policy.** "Rate-limited to once per second" (TAE1107 under `"log"`, TAE1105) uses
>   `performance.now()` in the loop, never in Systems. Under `"throw"` the rest of the failing phase
>   does not run; its queue is flushed, the phase is left, then the error is thrown, and the
>   Simulation stays usable.
>
> **Implementation note (review fixes).** One more reserved label, `phaseEnd`, is a **trailing**
> label: its members run after every System of the same phase that is not a member, without those
> Systems naming it (`PHASE_END_LABEL` in `schedule/scheduler.ts`). Among members, their own
> ordering and then registration order decide. A non-member that orders itself after a member is a
> cycle (TAE1101). `render.snapshot` uses it (§7.3), so unordered Game `postTick` Systems always
> run before the snapshot. The printed table shows only declared references, not the implied edges.

### 3.9 Time, loop and stepping (CORE-05, CORE-06)

```ts
// src/loop/time.ts
/** Time as seen by Tick-phase Systems. */
export interface TickTime {
  /** Always the fixed step: 1 / tickRate seconds, regardless of time scale. */
  readonly delta: number;
  readonly fixedDelta: number;
  /** 0-based index of the Tick being simulated (= Ticks completed before it). */
  readonly tick: number;
  /** Simulated seconds at the start of this Tick: tick * fixedDelta. */
  readonly elapsed: number;
}
/** Time as seen by frame-phase Systems. */
export interface FrameTime {
  /** Simulated seconds advanced this Frame: realDelta * scale (0 while paused). During step(n): n * fixedDelta. */
  readonly delta: number;
  /** Unscaled real seconds since the previous Frame (0 during step). */
  readonly realDelta: number;
  /** 0..1 interpolation between the previous and the latest Tick. 1 during step(n)'s frame phases. */
  readonly alpha: number;
  /** Frames run since start. */
  readonly frame: number;
  /** Ticks completed since start. */
  readonly tick: number;
  readonly fixedDelta: number;
  /** tick * fixedDelta. */
  readonly elapsed: number;
  readonly scale: number;
  readonly paused: boolean;
}
/** Resource "time" and game.time: read everything, control scale and pause. */
export interface TimeControl extends FrameTime {
  readonly tickRate: number;
  /** Total Ticks dropped by the catch-up cap. */
  readonly droppedTicks: number;
  /** 0..4 inclusive. NaN or out of range throws TAE1106. Takes effect at the next Frame's accumulation. */
  setScale(scale: number): void;
  /** No Ticks accumulate; Frames still run (input, frame phases). step() still works. */
  pause(): void;
  resume(): void;
}

/** Tick-based timers stored in `field.tick()` fields; they survive serialization. */
export const timer: {
  /** End Tick for a timer started now that lasts `seconds`: tick + ceil(seconds * tickRate - 1e-9). */
  start(time: TickTime | FrameTime, seconds: number): number;
  /** True once the end Tick is reached (endTick -1 = never started = false). */
  done(time: TickTime | FrameTime, endTick: number): boolean;
  /** Seconds left, 0 when done. */
  remaining(time: TickTime | FrameTime, endTick: number): number;
};
```

```ts
// src/loop/simulation.ts
export type SystemErrorPolicy = "throw" | "pause" | "log";
/** Reused object; read it, do not keep it. */
export interface FrameReport {
  readonly ticksRun: number;
  readonly ticksDropped: number;
}

export interface SimulationOptions {
  /** Default 1. */
  readonly seed?: Seed;
  /** Default 60. */
  readonly tickRate?: number;
  /** Default 5. */
  readonly maxCatchUpTicks?: number;
  /** Registered after corePlugin, in order. */
  readonly plugins?: readonly Plugin[];
  /** Validate spawn/add/emit data against schemas. Default true. */
  readonly validate?: boolean;
  /** Default "throw". */
  readonly onSystemError?: SystemErrorPolicy;
  /** Default 1024. */
  readonly maxEventBacklog?: number;
  /** Debug drawing records commands. Default false. */
  readonly debugDraw?: boolean;
}

/** The DOM-free kernel: registry + World + scheduler + fixed-step loop. Headless and browser Games both use it. */
export interface Simulation {
  readonly world: World;
  readonly registry: RegistryView;
  readonly time: TimeControl;
  /** new SeededRandom(deriveSeed(seed, "game")). */
  readonly random: SeededRandom;
  /** Advance exactly `ticks` Ticks (see the stepping contract). */
  step(ticks?: number): void;
  /** Run one Frame with this real delta through the accumulator (the rAF loop calls it). */
  advance(realDeltaSeconds: number): FrameReport;
  /** The resolved order as the table above. */
  describeSchedule(): string;
  /** Full System name; unknown names throw TAE1113 with did-you-mean. */
  setSystemEnabled(name: string, enabled: boolean): void;
  /** Run Plugin disposers (reverse order); afterwards every method throws TAE1111. */
  dispose(): void;
}
/**
 * Registers corePlugin + plugins, freezes the registry, resolves the schedule, creates Resources,
 * runs Plugin setups. Invalid options (tickRate not finite and > 0, maxCatchUpTicks not an integer
 * in 1..60, maxEventBacklog not a positive integer, seed not a finite number) throw TAE1112.
 */
export function createSimulation(options?: SimulationOptions): Simulation;
```

Frame algorithm (`advance(realDeltaSeconds)`), exact:

```text
realDelta = isFinite(realDeltaSeconds) && realDeltaSeconds > 0 ? realDeltaSeconds : 0
frame += 1;  realDeltaOfFrame = realDelta
frameDelta = paused ? 0 : realDelta * scale
runPhase("input")
if not paused: accumulator += realDelta * scale
ticksRun = 0
EPS = 1e-9                                  # seconds; absorbs float error in sums of 1/60
while accumulator + EPS >= fixedDelta and ticksRun < maxCatchUpTicks:
    runTick();  accumulator -= fixedDelta;  ticksRun += 1
ticksDropped = 0
if accumulator + EPS >= fixedDelta:
    ticksDropped = floor((accumulator + EPS) / fixedDelta)
    accumulator -= ticksDropped * fixedDelta
    droppedTicks += ticksDropped
    warn TAE1105 (at most once per second)
if accumulator < 0: accumulator = 0
alpha = accumulator / fixedDelta            # in [0, 1)
runPhase("preRender"); runPhase("render"); runPhase("postRender")
clear frame-lifetime debug draw buffers
return { ticksRun, ticksDropped }

runTick():
    clear tick-lifetime debug draw buffers
    runPhase("preTick"); runPhase("tick"); runPhase("postTick")    # each followed by its flush
    tick += 1

runPhase(p):
    world.phase = p; for each enabled System of p in resolved order: run(world, ctx)
    world.flush(); world.phase = null
```

Stepping contract (`step(ticks = 1)`). The same rule holds for `Simulation`, `HeadlessGame`,
`BrowserGame` and `window.__toyart`:

```text
require Number.isSafeInteger(ticks) and ticks >= 0, else TAE1104
require not inside a phase, else TAE1110
frame += 1;  realDeltaOfFrame = 0;  frameDelta = ticks * fixedDelta
runPhase("input")                         # once, even when ticks = 0
repeat ticks times: runTick()
accumulator = 0;  alpha = 1               # render shows exactly the latest Tick
runPhase("preRender"); runPhase("render"); runPhase("postRender")
```

- `step` is **synchronous** everywhere. It works paused, at time scale 0, before `start()` and while
  the browser loop is running (it then runs in addition to the loop's own Frames). It ignores time
  scale and does not change `paused`.
- Injected input with `{ ticks: n }` counts Ticks, so `setAxis("move", {x:1,y:0}, { ticks: 60 })`
  followed by `step(60)` affects exactly those 60 Ticks (§5.3).
- Exit criterion "max 5 catch-up ticks": with defaults, `advance(0.25)` runs 5 Ticks and drops 10.

> **Implementation note (stream B).**
>
> - `ctx.dt` is a getter for `ctx.time.delta`, and `ctx.time` is a live view of the clock (the
>   TickTime view reads `tick`/`elapsed` from it), so the loop never rewrites contexts and stores only
>   integers per Tick. Reason: unoptimized V8 code boxes every computed float it stores; the first
>   version of the loop allocated ~90 bytes per `step(1)` before tier-up.
> - The time scale is read once at the start of each `advance` Frame, so `setScale` from a System
>   in that Frame's `input` phase applies from the next Frame ("takes effect at the next Frame's
>   accumulation"). `pause()` follows the algorithm literally (checked after `input`).
> - `step` also clears the Frame-lifetime debug draw buffers after its frame phases, like `advance`.
> - `timer.start` computes `ceil(seconds / fixedDelta - 1e-9)` (TickTime has no `tickRate`); a
>   negative or NaN duration ends at the current Tick.
> - `dispose()` itself throws TAE1111 the second time ("every method"), and TAE1110 inside a phase.
> - The core Resources `time` and `debugDraw` find their Simulation through an internal
>   registry-keyed map (`loop/simulation_services.ts`), so they work whichever code creates
>   Resources. `world.resource("time") === simulation.time` and `ctx.debug === world.resource("debugDraw")`.
>
> **Implementation note (review fixes).** The catch-up loop also stops when the clock is paused:
> `while accumulator + EPS >= fixedDelta and ticksRun < maxCatchUpTicks and not paused`. So
> `time.pause()` from a Tick System, or the `"pause"` error policy, ends the Frame's catch-up after
> the current Tick; the whole Ticks still due are discarded (`accumulator %= fixedDelta`, not counted
> as dropped, no TAE1105) and the frame phases still run. `step(n)` is unchanged (it ignores pause).

### 3.10 Built-in Components, hierarchy and core Resources (CORE-13)

```ts
// src/ecs/builtin_components.ts
/** World Position (float64, absolute: never Floating Origin relative), rotation and scale. */
export const Transform = defineComponent("transform", {
  doc: "Where an Entity is in the Game World: float64 World Position, rotation and scale.",
  fields: {
    position: field.vec3({ unit: "m", doc: "World Position (float64, absolute)." }),
    rotation: field.quat({ doc: "World rotation (unit quaternion)." }),
    scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
  },
});
/** Makes `transform` follow a parent Entity. core.hierarchy overwrites the child's transform every Tick. */
export const Parent = defineComponent("parent", {
  doc:
    "Attaches this Entity to a parent; its transform is computed from the parent's and these local offsets.",
  fields: {
    entity: field.entity({ doc: "Parent Entity." }),
    position: field.vec3({ unit: "m", doc: "Local position." }),
    rotation: field.quat({ doc: "Local rotation." }),
    scale: field.vec3({ default: { x: 1, y: 1, z: 1 }, doc: "Local scale." }),
  },
});
/** Human-readable label for logs, the editor and automation (`findByName`, `find({ name })`). */
export const Name = defineComponent("name", {
  doc: "Human-readable label.",
  fields: { value: field.string({ maxLength: 64 }) },
});
/** Tag: not drawn (still simulated). */
export const Hidden = defineComponent("hidden", { doc: "Not drawn; still simulated.", fields: {} });

/** Resource "floatingOrigin". Zero in M01; M13 Recenters move it. */
export interface FloatingOrigin {
  readonly position: Readonly<Vec3>;
  /** Incremented on every Recenter. */
  readonly version: number;
}
```

`core.hierarchy` (postTick, label `transformHierarchy`) writes each child's `transform` from its
parent's `transform` and the local offsets. Parents always come before children: depth order is
cached and recomputed when `parent` membership or a `parent.entity` value changes, which is detected
by comparing the cached parent id each Tick. A cycle throws `TAE1006`. A `parent.entity` that is
null or dead leaves the transform untouched. A Tick System that writes a child's `transform`
directly is overwritten in `postTick`. That is documented behaviour.

Core Resources: `time: TimeControl`, `floatingOrigin: FloatingOrigin`, `debugDraw: DebugDraw`.

> **Implementation note (stream A).** Composition, with P the parent's `transform` and L the
> child's `parent` offsets: `position = P.position + P.rotation * (P.scale ⊙ L.position)`,
> `rotation = P.rotation * L.rotation`, `scale = P.scale ⊙ L.scale`. A parent without `transform`
> leaves the child untouched, like a null or dead one. The depth order is cached per World (a
> `WeakMap`, because the System definition is shared between Games); membership changes are
> detected with `existing: "skip"` hooks on the System's declared `parent`+`transform` query.

### 3.11 Debug draw (REN-26 seam)

```ts
// src/debug/debug_draw.ts
/**
 * Immediate-mode debug shapes in World Positions. Calls made in Tick phases last until the next Tick
 * starts; calls made in frame phases last one Frame. No-op (returns at once) when `enabled` is false,
 * which is the case headless and in production builds.
 */
export interface DebugDraw {
  readonly enabled: boolean;
  line(from: Readonly<Vec3>, to: Readonly<Vec3>, color?: ColorRef): void;
  arrow(from: Readonly<Vec3>, to: Readonly<Vec3>, color?: ColorRef): void;
  box(center: Readonly<Vec3>, size: Readonly<Vec3>, color?: ColorRef): void;
  sphere(center: Readonly<Vec3>, radius: number, color?: ColorRef): void;
  text(position: Readonly<Vec3>, text: string, color?: ColorRef): void;
}
```

Core records commands into preallocated buffers: 8192 segments per lifetime, and 256 labels. Overflow
drops commands and logs `TAE1304` once per Frame. Render's `debug_draw_three.ts` draws the buffers.
Gameplay never imports render to draw.

> **Implementation note (stream B).** The contract named no read side for render, so `DebugDraw`
> gains one member: `readonly buffers: { readonly tick: DebugDrawBuffer; readonly frame: DebugDrawBuffer }`.
> A `DebugDrawBuffer` holds `segmentCount`, `segmentPositions` (`Float64Array`, 6 numbers per
> segment, World Positions), `segmentColors` (`ColorRef | undefined` = render's default),
> `labelCount`, `labelPositions` (3 per label), `labelTexts` and `labelColors`; entries past the
> counts are stale. Every shape becomes segments (arrow 5, box 12, sphere 3 circles of 16 = 48); a
> shape that does not fit is dropped whole. Calls outside phases record with Frame lifetime.
> `DebugDrawBuffer` is exported from `src/debug/debug_draw.ts` and, since integration, from core's
> `mod.ts` (render still names it `DebugDraw["buffers"]["tick"]`, which is the same type).

### 3.12 Math (CORE-09)

Plain objects, out-parameter first, return `out`, nothing allocates except `create`/`identity`. A
`THREE.Vector3` is structurally a `Vec3`, so the helpers also work on render state. core never
imports three.js, which replaces CORE-09's "wrapping three.js math". CORE-09's matrices are not
needed by any M01 Component or System: render uses three.js matrices internally, and a core `mat4`
helper is added additively when a simulation-side need appears.

Files: `vec2.ts` (`vec2`), `vec3.ts` (`vec3`), `quat.ts` (`quat`), `scalar.ts` (`clamp` to
`wrapAngle`), `spring.ts` (`SpringParams`, `springStep`), `origin.ts` (`toOriginRelative`,
`fromOriginRelative`).

```ts
export const vec3: {
  create(x?: number, y?: number, z?: number): Vec3;
  set(out: Vec3, x: number, y: number, z: number): Vec3;
  copy(out: Vec3, a: Readonly<Vec3>): Vec3;
  add(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3;
  sub(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3;
  scale(out: Vec3, a: Readonly<Vec3>, s: number): Vec3;
  addScaled(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>, s: number): Vec3;
  lerp(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>, t: number): Vec3;
  length(a: Readonly<Vec3>): number;
  distance(a: Readonly<Vec3>, b: Readonly<Vec3>): number;
  /** Distance on the ground plane (ignores y). */
  distanceXZ(a: Readonly<Vec3>, b: Readonly<Vec3>): number;
  normalize(out: Vec3, a: Readonly<Vec3>): Vec3;
  dot(a: Readonly<Vec3>, b: Readonly<Vec3>): number;
  cross(out: Vec3, a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3;
  applyQuat(out: Vec3, v: Readonly<Vec3>, q: Readonly<Quat>): Vec3;
  equals(a: Readonly<Vec3>, b: Readonly<Vec3>, epsilon?: number): boolean;
};
export const vec2: {
  create(x?: number, y?: number): Vec2;
  set(out: Vec2, x: number, y: number): Vec2;
  copy(out: Vec2, a: Readonly<Vec2>): Vec2;
  add(out: Vec2, a: Readonly<Vec2>, b: Readonly<Vec2>): Vec2;
  scale(out: Vec2, a: Readonly<Vec2>, s: number): Vec2;
  length(a: Readonly<Vec2>): number;
  normalize(out: Vec2, a: Readonly<Vec2>): Vec2;
  clampLength(out: Vec2, a: Readonly<Vec2>, max: number): Vec2;
};
/** Yaw convention: rotation about +Y; at yaw 0 an Entity faces -Z; positive yaw turns toward -X (counterclockwise seen from above). */
export const quat: {
  identity(): Quat;
  setIdentity(out: Quat): Quat;
  fromYaw(out: Quat, radians: number): Quat;
  yawOf(q: Readonly<Quat>): number;
  fromEulerDeg(out: Quat, xDeg: number, yDeg: number, zDeg: number): Quat;
  multiply(out: Quat, a: Readonly<Quat>, b: Readonly<Quat>): Quat;
  slerp(out: Quat, a: Readonly<Quat>, b: Readonly<Quat>, t: number): Quat;
};
export function clamp(value: number, min: number, max: number): number;
export function lerp(a: number, b: number, t: number): number;
export function inverseLerp(a: number, b: number, value: number): number;
export function remap(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number,
): number;
/** Frame-rate independent exponential approach; lambda in 1/s. */
export function damp(current: number, target: number, lambda: number, dt: number): number;
export function degToRad(degrees: number): number;
export function radToDeg(radians: number): number;
/** Wrap to (-PI, PI]. */
export function wrapAngle(radians: number): number;
export interface SpringParams {
  stiffness: number;
  damping: number;
  mass: number;
}
/** Semi-implicit Euler step of a 1D spring, in place. */
export function springStep(
  state: { value: number; velocity: number },
  target: number,
  params: Readonly<SpringParams>,
  dt: number,
): void;
/** float64 World Position -> float32-safe position relative to the Floating Origin. The only sanctioned conversion. */
export function toOriginRelative(
  out: Vec3,
  worldPosition: Readonly<Vec3>,
  origin: Readonly<Vec3>,
): Vec3;
export function fromOriginRelative(
  out: Vec3,
  relative: Readonly<Vec3>,
  origin: Readonly<Vec3>,
): Vec3;
```

`SpringParams` lives in core. `@toyart/style` re-uses it for `CameraStyle.follow` and
`AnimationFeel.springs`.

> **Implementation note (stream 0).** §15 assigns the math helpers to no stream, so stream 0
> implemented `vec2`, `vec3`, `quat`, the scalar helpers, `springStep` and the origin conversions
> fully, with tests (`core/src/math/*_test.ts`). `fromEulerDeg` uses three.js's "XYZ" Euler order.

### 3.13 `packages/core/mod.ts` exports

Types and values: `ComponentTypes, ResourceTypes, EventTypes, ComponentName, ResourceName, EventName,
Vec2, Vec3, Quat, Hex, ColorRef, Unit, FieldDef (+ every *Field interface), Fields, FieldData,
FieldsData, field, assertNever, createData, mergeData, validateData, equalsData, copyData,
ComponentDefinition, defineComponent, ComponentData, EntityId, Entity, EntityWith, SpawnData,
DeepPartial, World, QuerySpec, Query, Unsubscribe, ResourceDefinition, defineResource, ResourceData,
EventDefinition, defineEvent, EventData, EventBus, EventReader, SystemEvents, PHASES, Phase,
TickPhase, FramePhase, SystemContext, SystemFunction, SystemDefinition, AnySystemDefinition,
defineSystem, QuerySpecs, Plugin, definePlugin, PluginContext, BehaviorDefinition, defineBehavior,
RegistryView, RegisteredComponent, RegisteredSystem, TickTime, FrameTime, TimeControl, timer,
SystemErrorPolicy, FrameReport, SimulationOptions, Simulation, createSimulation, corePlugin,
Transform, Parent, Name, Hidden, FloatingOrigin, DebugDraw, vec2, vec3, quat, clamp, lerp,
inverseLerp, remap, damp, degToRad, radToDeg, wrapAngle, SpringParams, springStep, toOriginRelative,
fromOriginRelative, Seed, SeedPart, deriveSeed, SeededRandom, murmur3, ToyArtError, ErrorCode,
ValidationProblem, isToyArtError, defineErrors, ErrorTemplate, didYouMean, coreErrors, LogLevel,
LogRecord, Logger, getLogger, setLogLevel, addLogSink, captureLogs, PackageInfo, coreInfo`.

> **Implementation note (review fixes).** core also exports `formatDidYouMean(candidates, form?)`
> (the one did-you-mean suffix every catalog and validation problem uses: `"sentence"` for Why
> lines, `"inline"` for problems) and `errorTemplate<P>()`, which writes a catalog entry's
> parameter type once (`errorTemplate<{ entity: number }>()({ code, title, level, what: (p) => ...,
> why: () => ..., fix: () => ... })`). Every catalog uses both; engine re-exports them for Game
> catalogs.

---

## 4. `@toyart/style` (STY-01 model; Diorama values needed by REN-08/REN-10)

```ts
// src/style_preset.ts: the docs/art-style/style-system.md sketch, verbatim, plus these M01 refinements
export type { Hex, SpringParams } from "@toyart/core";
export type MaterialFamilyId = "vinyl" | "glossyPlastic" | "clay" | "felt" | "wood" | "ceramic" | "fabric" | "paper" | "gelWater" | "collectible" | "emissive";
/** All family ids in documentation order (render uses it for the `mesh.family` enum). */
export const MATERIAL_FAMILIES: readonly [MaterialFamilyId, ...MaterialFamilyId[]];
export interface StylePreset { /* id, version: 1, palette, lighting, shading, materials, outline, rim, post, camera, animation, living, vfx, audio, ui */ }
/** M01 refinement of CameraStyle: near/far planes, follow dead zone and target height from diorama.md. */
export interface CameraStyle {
  projection: "perspective" | "nearOrtho";
  pitchDeg: number; yawDeg: number; rollDeg: number; fovDeg: number; distance: number; lookAhead: number;
  follow: SpringParams;
  /** Added in M01. Diorama: 1 / 120. */
  near: number; far: number;
  /** Added in M01: ground-plane dead zone around the target, meters. Diorama: { width: 1.0, depth: 0.6 }. */
  deadZone: { width: number; depth: number };
  /** Added in M01: aim point height above the target's position. Diorama: 0.5. */
  targetHeight: number;
}
export type StyleOverride = /* as in style-system.md */;

/** Shipped Style Preset ids in M01 ("storybook" arrives with STY-03 in M03). */
export type StylePresetId = "diorama";
/** Complete Diorama preset. Sections render reads (palette, lighting, shading, materials, rim, camera) use diorama.md values; others use documented defaults until STY-02 (M03). */
export const dioramaPreset: Readonly<StylePreset>;
export function getStylePreset(id: StylePresetId): Readonly<StylePreset>;

/**
 * Schema of a Style Preset (core field.*). Declared as `export const stylePresetFields = { ... } satisfies Fields`
 * (never annotated `: Fields`, which would erase its literal type). A compile-time test asserts
 * FieldsData<typeof stylePresetFields> equals StylePreset in both directions.
 */
export const stylePresetFields: { /* literal schema */ };
/** Validates every field and range; throws TAE4001 listing every problem. Toon mode without bands is a problem. */
export function validateStylePreset(value: unknown): StylePreset;
/** Base preset plus overrides applied in order (deep merge; arrays replaced). A string palette id throws TAE4004 in M01. */
export function resolveStyle(base: StylePresetId | StylePreset, overrides?: readonly StyleOverride[]): StylePreset;
/** Palette slot id -> Hex; a Hex passes through. Unknown slots throw TAE4002 with did-you-mean. */
export function resolveColor(style: Readonly<StylePreset>, color: ColorRef): Hex;

/** Resource "style". */
export interface StyleState {
  /** The resolved Style Preset every package reads. Never mutate it. */
  readonly preset: Readonly<StylePreset>;
  /** Incremented on every change; consumers compare it once per Frame. */
  readonly version: number;
  /** Replace the active style (validated); bumps `version`. */
  set(base: StylePresetId | StylePreset, overrides?: readonly StyleOverride[]): void;
}
export function createStylePlugin(options: { readonly style: StylePresetId | StylePreset; readonly overrides?: readonly StyleOverride[] }): Plugin;
```

Diorama values that M01 code reads (from [diorama.md](../art-style/diorama.md)):

| Path                              | Value                                                                                                                                                  |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `camera`                          | perspective, pitch 52°, yaw 0°, FOV 22°, distance 28 m, look-ahead 1.2 m, follow 120/20/1, near 1, far 120, dead zone 1.0 × 0.6 m, target height 0.5 m |
| `lighting.key`                    | `#FFF0D9`, 2.2, elevation 55°, azimuth 35°, space `"camera"`                                                                                           |
| `lighting.hemisphere` / `ambient` | `#CFE4FF` / `#E9D3B4` 1.0; `#F2E8FF` 0.15                                                                                                              |
| `lighting.shadows`                | enabled, strength 0.45, min brightness 0.58, softness 3 texels, AO 0.65                                                                                |
| `palette`                         | every slot in the diorama.md palette table; `shadowTint #5A5B9E`, `aoTint #6B5A8E`, `sky #CFE4FF`, `horizon #DCEAF8`, `bounce #E9D3B4`, `ink #3B3552`  |
| `shading`                         | mode `"soft"`, wrap 0.30, no bands, specular `{ threshold 0.92, softness 0.04, intensity 0.25 }`                                                       |
| `rim`                             | power 3.0, intensity 0.35, `#EAF4FF`                                                                                                                   |
| `materials.vinyl`                 | roughness 0.40, metalness 0, wrap 0.25 (other families: principles.md §5)                                                                              |
| `shading.gradient`                | top +0.06, bottom −0.10, hue shift 8° (principles.md §6)                                                                                               |

Sections no M01 code reads (`outline`, `post`, `animation`, `living`, `vfx`, `audio`, `ui`) take
their values from diorama.md and principles.md where those give one. Where neither does, use a
neutral value (0, `false`, `[]`, `"#000000"`) with a `// TODO(STY-02)` comment. `diorama_test.ts`
checks only that those sections validate. Material families give the middle of the principles.md
§5 roughness range and its wrap.

The Diorama preset uses `shading.mode: "soft"`, so the M01 sandbox shows the soft wrap path of the
toon material (`toonMix` 0). The banded path is covered by `toon_params_test.ts` and visible with
`styleOverrides: [{ shading: { mode: "toon", bands: {...} } }]`.

> **Implementation note (stream D).** Choices the signatures leave open, now fixed (no public
> signature changed):
>
> - `validateStylePreset` runs `validateData(stylePresetFields, value)` plus rules a field schema
>   cannot express, all reported in one TAE4001: toon mode needs `bands`; bands have 2..5 `values`
>   and exactly one `threshold` fewer, strictly ascending (the render uniform layout); `camera.near
>   < camera.far`; palette slot ids are kebab-case; every palette has the principles.md §3.5
>   gameplay slots (`hero-primary`, `hero-accent`, `collectible`, `hazard`, `hazard-stripe`,
>   `cream`); `vfx.palette` slot ids exist. Schema ranges are hard limits; the art-direction ranges
>   in docs/art-style are guidance.
> - The type-equality check is exact (`Equals` over a recursive `Normalize`), not two-way
>   assignability, which would miss an optional field missing on one side.
> - `resolveStyle` returns a fresh, unfrozen, validated copy. Its merge follows the schema: a
>   `post.dof` override naming another `mode` replaces the whole value; unknown keys are copied
>   through so validation reports them with did-you-mean. A non-object override is TAE4001 at path
>   `overrides[i]`.
> - `dioramaPreset` and `style.preset` are deeply frozen. `style.version` starts at 1; a failed
>   `set` throws and changes neither `preset` nor `version`. `createStylePlugin` resolves eagerly,
>   so a bad style throws from `createGame`; each World gets its own `StyleState`.
> - The palette `slots` hold every row of the diorama.md palette table, including `ink`,
>   `shadow-tint`, `ao-tint`, `sky`, `horizon` and `bounce`, so recipes can reference them by slot
>   id too. Materials without a documented wrap (`gelWater`, `emissive`) omit `wrap` (render uses
>   `shading.wrap`); micro detail is omitted until STY-08.

---

## 5. `@toyart/input` (INP-01..04)

### 5.1 Names, Bindings and options

```ts
// src/input_names.ts
/** Action names (pressed/released intents). Games add names by augmenting `@toyart/engine`. */
export interface InputActions {
  jump: true;
  interact: true;
}
/** Axis names with their dimension. */
export interface InputAxes {
  move: "2d";
  look: "2d";
  zoom: "1d";
}
export type ActionName = keyof InputActions & string;
export type AxisName = keyof InputAxes & string;
/** Value of an Axis: Vec2 (each component -1..1, y+ = up/forward) for 2D, number for 1D. */
export type AxisValue<K extends AxisName> = InputAxes[K] extends "2d" ? Vec2 : number;
```

```ts
// src/bindings.ts
/** Layout-independent physical key (KeyboardEvent.code). The full union lives in the file. */
export type KeyCode =
  | `Key${
    | "A"
    | "B"
    | "C"
    | "D"
    | "E"
    | "F"
    | "G"
    | "H"
    | "I"
    | "J"
    | "K"
    | "L"
    | "M"
    | "N"
    | "O"
    | "P"
    | "Q"
    | "R"
    | "S"
    | "T"
    | "U"
    | "V"
    | "W"
    | "X"
    | "Y"
    | "Z"}`
  | `Digit${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | `F${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12}`
  | "Space"
  | "Enter"
  | "Escape"
  | "Tab"
  | "Backspace"
  | "ShiftLeft"
  | "ShiftRight"
  | "ControlLeft"
  | "ControlRight"
  | "AltLeft"
  | "AltRight"
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Minus"
  | "Equal"
  | "Backquote";

/**
 * A physical control as plain data (persistable for rebinding later). Gamepad buttons use positional
 * names (South = bottom face button, standard mapping).
 */
export type Binding =
  | KeyCode
  | "WASD"
  | "Arrows"
  | `Mouse.${"Left" | "Right" | "Middle" | "Wheel" | "Delta"}`
  | `Gamepad.${
    | "South"
    | "East"
    | "West"
    | "North"
    | "L1"
    | "R1"
    | "L2"
    | "R2"
    | "Select"
    | "Start"
    | "LeftStickPress"
    | "RightStickPress"
    | "LeftStick"
    | "RightStick"
    | "DPad"}`
  | `Touch.${"Stick" | "Drag" | "Pinch" | "ButtonA" | "ButtonB"}`
  | {
    readonly composite: "2d";
    readonly up: KeyCode;
    readonly down: KeyCode;
    readonly left: KeyCode;
    readonly right: KeyCode;
  }
  | { readonly composite: "1d"; readonly negative: KeyCode; readonly positive: KeyCode };

/** "button" for Actions; "1d"/"2d" for Axes. Unknown strings throw TAE3002. */
export function bindingDimension(binding: Binding): "button" | "1d" | "2d";
/** Checks an untyped value (JSON, automation, URL) and returns it as a Binding. Unknown or malformed values throw TAE3002. */
export function parseBinding(value: unknown): Binding;
```

Binding dimensions:

- **button:** keys, mouse buttons, gamepad buttons, `Gamepad.L2`/`R2` with threshold 0.5,
  `Touch.ButtonA`/`B`.
- **2d:** `WASD`, `Arrows`, 2d composites, sticks, `DPad`, `Mouse.Delta`, `Touch.Stick` (a drag
  that starts in the left half of the canvas, radius 60 px), `Touch.Drag` (right half, px delta).
- **1d:** `Mouse.Wheel`, 1d composites, `Touch.Pinch`.

```ts
// src/default_bindings.ts (M01 has one implicit Binding Context, "gameplay"; the stack arrives in M05)
export interface InputOptions {
  /** Merged over the defaults per name; `[]` unbinds. Every binding must be "button" (TAE3003). */
  readonly actions?: { readonly [A in ActionName]?: readonly Binding[] };
  /** Merged over the defaults per name; `dimension` must match InputAxes and every binding (TAE3003). */
  readonly axes?: {
    readonly [X in AxisName]?: {
      readonly dimension: InputAxes[X];
      readonly bindings: readonly Binding[];
    };
  };
  /** Radial stick deadzone, rescaled. Default 0.15. */
  readonly deadzone?: number;
  /** On-screen touch buttons in the Overlay. Default "auto" (shown on touch devices). */
  readonly touchControls?: "auto" | "on" | "off";
  /** INP-01 pointer lock: "onClick" requests it on a canvas click (Escape releases). Default "off". */
  readonly pointerLock?: "off" | "onClick";
}
export const defaultInputOptions: {
  readonly actions: {
    jump: ["Space", "Gamepad.South", "Touch.ButtonA"];
    interact: ["KeyE", "Gamepad.West", "Touch.ButtonB"];
  };
  readonly axes: {
    move: {
      dimension: "2d";
      bindings: ["WASD", "Arrows", "Gamepad.LeftStick", "Gamepad.DPad", "Touch.Stick"];
    };
    look: { dimension: "2d"; bindings: ["Mouse.Delta", "Gamepad.RightStick", "Touch.Drag"] };
    zoom: {
      dimension: "1d";
      bindings: [
        "Mouse.Wheel",
        { composite: "1d"; negative: "Minus"; positive: "Equal" },
        "Touch.Pinch",
      ];
    };
  };
};
```

A Game adds a name in two places that check each other. The type map makes the name usable in
code, and the options give it Bindings. A name in the options that is missing from the type map is a
compile error. A name used at runtime (automation) that has no options entry throws `TAE3001`.

```ts
declare module "@toyart/engine" {
  interface InputActions {
    dash: true;
  }
}
createGame({ input: { actions: { dash: ["ShiftLeft", "Gamepad.East"] } } /* ... */ });
```

### 5.2 Reading and injecting

```ts
// src/input_state.ts
/**
 * Resource "input" (ResourceTypes.input = Input). What Systems read; gameplay never sees raw devices.
 * In Tick phases every method returns the values latched by `input.latch` for this Tick (so a
 * Tick's input is deterministic and replayable); in other phases, the values from `input.poll`.
 */
export interface Input {
  /** Went down since the previous Tick (in Tick phases) or the previous Frame (in other phases). Never missed, never doubled. */
  pressed(action: ActionName): boolean;
  /** Went up since the previous Tick / Frame. */
  released(action: ActionName): boolean;
  /** Down (Tick phases: at this Tick's latch). */
  held(action: ActionName): boolean;
  /** Analog strength 0..1 (triggers); 0 or 1 for digital controls. */
  value(action: ActionName): number;
  /** Axis value (Tick phases: latched for this Tick). 2D values have length <= 1. The returned Vec2 is reused: do not keep it. */
  axis<K extends AxisName>(name: K): Readonly<AxisValue<K>>;
  /** Device the Player used last (Glyphs, later). */
  readonly device: "keyboardMouse" | "gamepad" | "touch" | "none";
}
/** Options for injected input. */
export interface InjectOptions {
  /** Number of Ticks the injection lasts (counted from the next Tick). Omit: until release()/clear(). */
  readonly ticks?: number;
}
/** game.input: Input plus injection for tests, automation and AI agents. Injected values override devices while active. */
export interface GameInput extends Input {
  press(action: ActionName, options?: InjectOptions): void;
  release(action: ActionName): void;
  setAxis<K extends AxisName>(axis: K, value: AxisValue<K>, options?: InjectOptions): void;
  /** End every injection. */
  clear(): void;
}
/**
 * The Resource "input" object with its injection methods. The Resource value is the GameInput
 * implementation; ResourceTypes types it as `Input` so Systems cannot inject. Used by engine for
 * `game.input` and automation; not re-exported to game code. TAE1202 if the input Plugin is missing.
 */
export function getGameInput(world: World): GameInput;
/** Plugin "input": Resource `input`, Systems `input.poll` (phase input) and `input.latch` (preTick). */
export function createInputPlugin(
  options: InputOptions & { readonly devices: "browser" | "none" },
): Plugin;
```

```ts
// src/devices/device_targets.ts
/** The part of EventTarget the adapters use, so tests can pass fakes. */
export type EventTargetLike = Pick<EventTarget, "addEventListener" | "removeEventListener">;
/** The part of the Gamepad API the adapter reads (standard mapping). */
export interface GamepadLike {
  readonly connected: boolean;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}
/** Where DOM devices listen. Engine builds it in start() (browser only). */
export interface DeviceTargets {
  /** keydown/keyup and blur (releases everything): `window`. */
  readonly keyboard: EventTargetLike;
  /** pointer*, wheel and contextmenu events: the canvas. */
  readonly pointer: EventTargetLike & {
    getBoundingClientRect(): { left: number; top: number; width: number; height: number };
    requestPointerLock?(): void;
  };
  /** Overlay root for on-screen touch controls; null disables them. */
  readonly overlay: HTMLElement | null;
  /** Polled by input.poll every Frame (hot-plug, up to 4 pads): `() => navigator.getGamepads()`. */
  readonly getGamepads: () => readonly (GamepadLike | null)[];
  /** Decides touchControls "auto": `matchMedia("(pointer: coarse)").matches`. */
  readonly isTouchDevice: boolean;
}

// src/devices/attach_devices.ts
/** Start feeding DOM device state into the World's input Resource. Returns detach (removes every listener and DOM node). */
export function attachDevices(world: World, targets: DeviceTargets): () => void;
```

Semantics:

- **Systems.** `input.poll` (phase `input`) reads device state, computes Frame edges and the current
  values, and applies active injections. `input.latch` (first System in `preTick`) computes Tick
  edges from every transition since the previous latch, so a tap between Ticks is never lost. It
  also advances injection Tick counters.
- **Which edges.** `pressed`/`released` use `world.phase`: Tick edges in Tick phases, Frame edges
  otherwise.
- **Combining.** Several Bindings combine per name. For Actions, held = any binding held. For Axes,
  the value with the largest magnitude wins. Key composites are normalized to length 1 on diagonals.
  Stick values use a radial deadzone, rescaled from 0 to 1.
- **Injection timing.** An injection applies from the next `input.poll` (Frame reads) and the next
  `input.latch` (Tick reads). With `{ ticks: n }` it covers exactly the next n Ticks, then reverts
  to device values. `press(a, { ticks: 1 })` gives `pressed` and `held` in the next Tick and
  `released` in the Tick after. A wrong value shape throws `TAE3004`. An unknown name throws
  `TAE3001`.
- **Headless.** `devices: "none"`: only injection drives input. DOM adapters never load headless.
  They take `DeviceTargets` (minimal `EventTarget`-like interfaces) so they can be unit-tested with
  fakes.
- **Multiple pads.** Up to 4 connected pads combine like several Bindings (any button held, largest
  stick magnitude wins).
- **`look` and `zoom`.** They have default Bindings, but no engine System reads them in M01. Game
  Systems may (for example a Tick System writing `camera.zoom` from the `zoom` Axis).

> **Implementation note (stream E).**
>
> - **TAE3005 `invalidInputOption`** (new code, `docs/errors.md` heading added): malformed
>   `InputOptions` (`deadzone` outside 0..1, unknown `touchControls`/`pointerLock`/`devices`
>   values, an `actions`/`axes` entry that is not a list or `{ dimension, bindings }`) and an
>   `InjectOptions.ticks` that is not a non-negative safe integer. No existing code fitted these.
>   Options validation collects every problem; the first one decides the thrown code (TAE3002,
>   TAE3003 or TAE3005). `{ ticks: 0 }` is valid and injects nothing.
> - **Edges of a tap.** A device tap that starts and ends between two latches gives `pressed` and
>   `released` in the same Tick with `held` false. While an injection is active, device
>   transitions of that Action are masked; when it ends, `released` follows unless a device holds
>   the Action.
> - **Relative controls.** `Mouse.Delta` and `Touch.Drag` are pixels per Frame (y+ = up),
>   `Mouse.Wheel` is notches (100 px, 3 lines or 1 page per notch, positive away from the Player)
>   and `Touch.Pinch` is the change of finger distance in steps of 100 px (positive = spread). Their
>   Tick value is the sum since the previous latch (later Ticks of the same Frame see 0); their
>   Frame value is the sum since the previous poll. "Length <= 1" holds for sticks, D-pad, key
>   composites and `Touch.Stick`; deltas and injected values are used as given.
> - **Touch.** `Touch.Stick` also gets the radial deadzone. A second touch in the right half while
>   dragging turns the drag into a pinch; lifting one finger hands the drag to the other.
> - **Gamepads.** Pads whose `mapping` is not `"standard"` are skipped (one info log); the D-pad
>   is normalized like key composites.
> - **Internals.** The Resource value is the internal `InputRuntime` class (`src/input_state.ts`);
>   options are resolved in `src/resolve_input_options.ts`. `attachDevices` throws a `TypeError`
>   when the World's `input` Resource is not the one `createInputPlugin` registered. Test doubles
>   live in `src/testing/fakes.ts`.

---

## 6. `@toyart/animation` (ANI-01)

```ts
// src/easing.ts
export const EASE_NAMES: readonly [
  "linear",
  "easeInSine",
  "easeOutSine",
  "easeInOutSine",
  "easeInQuad",
  "easeOutQuad",
  "easeInOutQuad",
  "easeInCubic",
  "easeOutCubic",
  "easeInOutCubic",
  "easeInQuart",
  "easeOutQuart",
  "easeInOutQuart",
  "easeInQuint",
  "easeOutQuint",
  "easeInOutQuint",
  "easeInExpo",
  "easeOutExpo",
  "easeInOutExpo",
  "easeInCirc",
  "easeOutCirc",
  "easeInOutCirc",
  "easeInBack",
  "easeOutBack",
  "easeInOutBack",
  "easeInElastic",
  "easeOutElastic",
  "easeInOutElastic",
  "easeInBounce",
  "easeOutBounce",
  "easeInOutBounce",
  "springy",
];
export type EaseName = typeof EASE_NAMES[number];
/** Penner formulas; springy(t) = 1 - exp(-6t) * cos(4 * PI * t). The last step always lands exactly on `to`. */
export function ease(name: EaseName, t: number): number;
```

```ts
// src/numeric_path.ts
type NumericPaths<T, P extends string, D extends unknown[] = []> = D["length"] extends 4 ? never : {
  [K in keyof T & string]: T[K] extends number ? `${P}${K}`
    : T[K] extends Quat ? never // quaternions are never tweened component-wise
    : T[K] extends readonly unknown[] ? never
    : T[K] extends object ? NumericPaths<T[K], `${P}${K}.`, [...D, 0]>
    : never;
}[keyof T & string];
/** Every "component.field[.sub]" path ending in a number: "transform.position.y", "mesh.offset.scale.y", "mover.speed". */
export type NumericPath = {
  [C in ComponentName]: NumericPaths<ComponentTypes[C], `${C}.`>;
}[ComponentName];
```

```ts
// src/tweens_component.ts: fully typed from its schema (no widening)
export const Tweens = defineComponent("tweens", {
  doc:
    "Running tweens on this Entity's numeric Component fields (plain data: saved, inspected, replayed).",
  fields: {
    list: field.list(
      field.object({
        id: field.integer({ default: 1, min: 1 }),
        path: field.string({ doc: "A NumericPath." }),
        start: field.enum(["current", "given"], {
          doc: "current: `from` is captured on the first update.",
        }),
        from: field.number(),
        target: field.enum(["absolute", "relative"], {
          doc: "relative: `to` is added to `from` when captured.",
        }),
        to: field.number(),
        duration: field.number({ min: 0, unit: "s" }),
        delay: field.number({ min: 0, unit: "s" }),
        ease: field.enum(EASE_NAMES),
        repeat: field.integer({ min: -1, doc: "Extra plays; -1 = forever." }),
        yoyo: field.boolean({ doc: "Reverse direction on each repeat." }),
        elapsed: field.number({ min: 0, unit: "s" }),
        started: field.boolean(),
        tag: field.string({ maxLength: 32 }),
      }),
      { maxLength: 32 },
    ),
    nextId: field.integer({ default: 1, min: 1 }),
  },
});
export type TweenData = ComponentData<typeof Tweens>["list"][number];
// declare module "@toyart/core" { interface ComponentTypes { tweens: ComponentData<typeof Tweens> } }
```

```ts
// src/tween.ts
/** Exactly one of `to` (absolute) or `by` (relative to the start value). */
export type TweenTarget = { readonly to: number; readonly by?: never } | {
  readonly by: number;
  readonly to?: never;
};
export type TweenOptions = TweenTarget & {
  /** Start value; default: the field's value when the tween starts. */
  readonly from?: number;
  /** Seconds, >= 0. */
  readonly duration: number;
  /** Seconds before starting (first play only). Default 0. */
  readonly delay?: number;
  /** Default "easeInOutSine". */
  readonly ease?: EaseName;
  /** Extra plays; -1 = forever. Default 0. */
  readonly repeat?: number;
  /** Default false. */
  readonly yoyo?: boolean;
  /** Label for cancelTweens and the tweenFinished event. Default "". */
  readonly tag?: string;
};
/**
 * Tween one numeric Component field. Returns the tween id (unique per Entity).
 * The path is compiled and checked against the registry at once (TAE5001): it must end in a
 * `number` field or a component of a `vec2`/`vec3` field; `integer`, `tick`, `quat` and list paths
 * are rejected. Bad options throw TAE5003.
 * The tween is appended to `world.ensure(entity, "tweens").list`, so several tween() calls on an
 * Entity without `tweens` in one phase all survive the flush. It advances from the next
 * animation.tweens run that sees it.
 */
export function tween(
  world: World,
  entity: Entity,
  path: NumericPath,
  options: TweenOptions,
): number;
/** Tweens one after another (delays computed). Returns their ids. */
export function tweenSequence(
  world: World,
  entity: Entity,
  steps: readonly ({ readonly path: NumericPath } & TweenOptions)[],
): number[];
/** Stop tweens: all, or those matching `tag` / `id`. Values stay where they are; no event is emitted. */
export function cancelTweens(
  world: World,
  entity: Entity,
  filter?: { readonly tag?: string; readonly id?: number },
): void;

// src/tween_finished_event.ts
export const TweenFinished = defineEvent("tweenFinished", {
  doc: "A tween completed (never emitted for repeat -1 or cancelled tweens).",
  fields: {
    entity: field.entity(),
    id: field.integer(),
    path: field.string(),
    tag: field.string(),
  },
});
export const animationPlugin: Plugin; // Component tweens, event tweenFinished, System animation.tweens
```

`animation.tweens` semantics (phase `postTick`, label `animation`, `after: ["physicsWriteback"]`,
`before: ["core.hierarchy"]`):

1. Each tween advances `elapsed` by `fixedDelta` per Tick, so tweens respect pause, time scale and
   `step`, and are deterministic.
2. While `elapsed < delay`, nothing happens. On the first update past the delay: if `start` is
   `"current"`, `from` is set to the current field value. If `target` is `"relative"`,
   `to = from + to`. Then `started` is set to true.
3. The value is `from + (to - from) * ease(t)` with `t = clamp((elapsed - delay) / duration, 0, 1)`
   (duration 0 ⇒ t = 1). A yoyo repeat swaps direction. A repeat replays the same `from`/`to` (no
   accumulation).
4. On completion the exact end value is written, the tween is removed from `list`, and
   `tweenFinished` is emitted. The `tweens` Component stays (with an empty list) to avoid
   structural churn.
5. If the target Component is missing on the Entity, the tween is removed and `TAE5002` is logged
   (warning, once per path).
6. Writes go through cached compiled accessors (one Map lookup per tween, no allocation).

How ANI-01's list maps onto this API: sequences are `tweenSequence`; parallel groups are several
`tween()` calls (all tweens on an Entity advance together); delays, yoyo and repeat are options;
callbacks are the `tweenFinished` event (data, not functions, so tweens stay serializable). Two
tweens on the same path both write it; the one added later wins each Tick.

Ordering rationale: tweens run after physics writeback (M02), so a visual tween is not overwritten.
They run before `core.hierarchy`, so tweened parents move their children in the same Tick, and
before `render.snapshot`, so render interpolates tweened values smoothly at any display rate.

> **Implementation note (stream F).**
>
> - The `tweens` schema's `id` is `field.integer({ default: 1, min: 1 })`: with the eager `field.*`
>   validation (§3.2) the original `field.integer({ min: 1 })` throws TAE1005 (default 0 below
>   `min`).
> - Timing details the rules above leave open: the delay has passed, and `t` and play boundaries
>   are computed, with the Simulation's 1e-9 s tolerance, so a 1 s tween finishes on exactly the
>   60th Tick. A tween added with no delay advances one `fixedDelta` on its first update. Play `p`
>   covers `[delay + p * duration, delay + (p + 1) * duration)`; with `yoyo`, odd plays run
>   `to → from`, so a yoyo tween with an odd `repeat` ends (and finishes) at `from`.
> - Valid paths may also pass through `object` fields and `record` fields with fixed `keys`;
>   `range`, `optional`, `variant` and key-less `record` fields are rejected with TAE5001 like
>   `integer`, `tick`, `quat` and `list`.
> - TAE5003 also covers a 33rd tween on one Entity (the list's `maxLength` is 32), a `repeat: -1`
>   step that is not the last step of a `tweenSequence`, an unknown `ease`, a non-finite
>   `to`/`by`/`from` and a `tag` longer than 32 characters. All problems are listed at once in
>   `problems`; `tween()` and `tweenSequence()` append nothing when they throw.
> - `tweenSequence` step `i` gets `delay = (end of step i - 1) + own delay`, where a step ends after
>   `delay + duration * (repeat + 1)`.
> - `cancelTweens` inside a phase also cancels tweens that `tween()` queued earlier in the same
>   phase on an Entity without `tweens` (it reaches them through `world.ensure`).
> - Tween data written without `tween()` (automation `set`, loaded data) with an invalid path is
>   dropped by `animation.tweens`, which logs its TAE5001 once per path at `error` level.

---

## 7. `@toyart/render` (REN-01, 02, 04, 08, 10, 20, 26, 27)

### 7.1 Components (three-free, registered in headless Games too)

```ts
// src/components.ts
export const Mesh = defineComponent("mesh", {
  doc: "A procedural toy shape drawn with the Style Preset's toon material.",
  fields: {
    shape: field.enum(["roundedBox", "box", "sphere", "capsule", "cylinder", "cone", "torus"], {
      doc: "Fits the bounding box `size`; torus lies in XZ, tube diameter = size.y.",
    }),
    size: field.vec3({
      default: { x: 1, y: 1, z: 1 },
      unit: "m",
      doc: "Bounding size, multiplied by transform.scale.",
    }),
    cornerRadius: field.number({
      default: 0.08,
      min: 0,
      unit: "m",
      doc: "roundedBox corners, cylinder bevel.",
    }),
    color: field.color({ default: "cream", doc: "Palette slot id (preferred) or #RRGGBB." }),
    family: field.enum(MATERIAL_FAMILIES, { default: "vinyl" }),
    offset: field.object({
      position: field.vec3({ unit: "m" }),
      rotationDeg: field.vec3({ unit: "deg", doc: "Euler XYZ, tween-friendly." }),
      scale: field.vec3({ default: { x: 1, y: 1, z: 1 } }),
    }, {
      doc:
        "Visual-only offset on top of transform (bob, spin, squash). Never read by gameplay or physics.",
    }),
    castShadow: field.boolean({ default: true }),
    receiveShadow: field.boolean({ default: true }),
    layer: field.enum(["props", "decor", "editor", "debug"], {
      doc: "Culling distance class (decor 60 m, props 150 m); editor/debug hidden in Play Mode.",
    }),
  },
});

export const Camera = defineComponent("camera", {
  doc:
    "The view. The rig follows the Perspective; pitch, FOV, distance and springs come from style.camera.",
  fields: {
    follow: field.entity({
      doc:
        "Entity to follow (aim point = its position + style.camera.targetHeight). Null: aim at this Entity's transform, else the origin.",
    }),
    zoom: field.number({ default: 1, min: 0.5, max: 2, doc: "Multiplies style.camera.distance." }),
    yawDeg: field.number({ unit: "deg", doc: "Added to style.camera.yawDeg." }),
    active: field.boolean({
      default: true,
      doc: "Exactly one active camera is used (lowest id); extras log TAE2003.",
    }),
  },
});

export const Light = defineComponent("light", {
  doc:
    "Local point or spot light. Key, hemisphere and ambient light come from the Style Preset. Nearest N to the camera target are lit (Quality Preset: low 1, medium 4, high 8).",
  fields: {
    kind: field.enum(["point", "spot"]),
    color: field.color({ default: "#FFD9A0" }),
    intensity: field.number({ default: 5, min: 0 }),
    range: field.number({ default: 6, min: 0, unit: "m" }),
    angleDeg: field.number({
      default: 45,
      min: 1,
      max: 89,
      unit: "deg",
      doc: "Spot cone half-angle.",
    }),
    castShadow: field.boolean(),
  },
});
// declare module "@toyart/core" { interface ComponentTypes { mesh: ...; camera: ...; light: ... } }
```

### 7.2 Renderer, pure helpers and the plugin

```ts
// src/renderer.ts
export type RendererPreference = "auto" | "webgpu" | "webgl2";
export interface RenderStats {
  readonly fps: number;
  readonly frameMs: number;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly objects: number;
}
export interface CaptureOptions {
  /** Default 1280. */
  readonly width?: number;
  /** Default 720. */
  readonly height?: number;
}
export interface CapturedPixels {
  readonly width: number;
  readonly height: number;
  /** RGBA8, top row first. */
  readonly rgba: Uint8Array;
}

/** game.renderer (BrowserGame only). three.js objects behind it are derived state. */
export interface Renderer {
  /** "none" until start() finished creating the backend. */
  readonly backend: "webgpu" | "webgl2" | "none";
  /** The canvas render created inside the container; null until start(). Input attaches pointer events to it. */
  readonly canvas: HTMLCanvasElement | null;
  /** Updated every Frame by render.draw; fps and frameMs are means over the last 0.5 s. */
  readonly stats: Readonly<RenderStats>;
  /**
   * Render the current state once at a fixed size and return a PNG (REN-27). Before start: TAE2002.
   * Defined as `encodePng(await this.capturePixels(options))`, so automation exercises the same path.
   */
  capture(options?: CaptureOptions): Promise<Blob>;
  /** Same render, raw pixels (automation stats, QA-04 later). */
  capturePixels(options?: CaptureOptions): Promise<CapturedPixels>;
  /** Debug only: the derived Object3D (typed unknown so render's public types stay three-free). Never write to it. */
  objectOf(entity: Entity): unknown;
}

// src/encode_png.ts (three-free)
/** PNG Blob from RGBA pixels (OffscreenCanvas 2D + convertToBlob). Failure: TAE2005. */
export function encodePng(pixels: CapturedPixels): Promise<Blob>;

// src/materials/toon_params.ts (pure, headless-tested)
/** Everything the shared toon uniforms hold, derived from the resolved Style Preset. */
export interface ToonParams {
  /** shading.mode: soft = 0, toon = 1. */
  readonly toonMix: number;
  readonly wrap: number;
  /** 0 when shading.bands is absent; otherwise 2..5. */
  readonly bandCount: number;
  /** Padded to 4 / 5 entries. */
  readonly bandThresholds: readonly [number, number, number, number];
  readonly bandValues: readonly [number, number, number, number, number];
  readonly bandSoftness: number;
  readonly specular: {
    readonly threshold: number;
    readonly softness: number;
    readonly intensity: number;
  };
  readonly shadowTint: Hex;
  readonly shadowStrength: number;
  readonly minBrightness: number;
  readonly rim: { readonly power: number; readonly intensity: number; readonly color: Hex };
  readonly gradient: { readonly top: number; readonly bottom: number };
}
export function toonParamsFromStyle(style: Readonly<StylePreset>): ToonParams;
/** Per-material inputs: resolved base color plus the family's roughness/metalness/wrap (-1 = use global wrap). */
export function toonSurfaceFromStyle(
  style: Readonly<StylePreset>,
  family: MaterialFamilyId,
  color: ColorRef,
): { color: Hex; roughness: number; metalness: number; wrap: number };

// src/camera/three_quarter_pose.ts (pure)
/** Camera position and look-at point (float64, World Positions) for an aim point, from style.camera and the camera Component. */
export function threeQuarterPose(
  out: { position: Vec3; target: Vec3 },
  aim: Readonly<Vec3>,
  camera: Readonly<StylePreset["camera"]>,
  zoom: number,
  extraYawDeg: number,
): void;

// src/lighting/light_params.ts (pure)
/**
 * Unit vector from a lit point toward the key light (principles.md §4 convention): elevation above the
 * horizon, azimuth from the camera's backward direction toward the camera's left. With space
 * "camera" the azimuth is relative to `cameraYawDeg`; with "world" it ignores it.
 */
export function keyLightDirection(
  out: Vec3,
  key: Readonly<StylePreset["lighting"]["key"]>,
  cameraYawDeg: number,
): Vec3;
/** Writes into `out` the indices of the `max` positions nearest to `target` (ties: lower index first); returns the count. No allocation. */
export function selectNearestLights(
  out: Int32Array,
  positions: readonly Readonly<Vec3>[],
  target: Readonly<Vec3>,
  max: number,
): number;

// src/culling/layer_culling.ts (pure)
/** REN-20 distances in meters from the camera position. */
export const LAYER_CULL_DISTANCE: {
  readonly props: 150;
  readonly decor: 60;
  readonly editor: number; // Infinity
  readonly debug: number; // Infinity
};
/** editor/debug layers are visible only when `showDebugLayers` (debug overlay on); others by distance. */
export function isLayerVisible(
  layer: "props" | "decor" | "editor" | "debug",
  distance: number,
  showDebugLayers: boolean,
): boolean;

// src/quality.ts (pure)
export type QualityLevel = "low" | "medium" | "high";
/** What a Quality Preset changes in M01 (style-system.md "Quality presets"). */
export interface QualitySettings {
  /** high 2, medium 1.5, low 1. */
  readonly pixelRatioCap: number;
  /** high 2048, medium 1024, low 0 (= shadow maps off). */
  readonly shadowMapSize: number;
  /** high 8, medium 4, low 1. */
  readonly maxLocalLights: number;
}
export function qualitySettings(level: QualityLevel): QualitySettings;

// src/render_plugin.ts
export interface RenderPluginOptions {
  /** "headless": components only. "browser": components + Systems (no-op until the backend is ready). */
  readonly mode: "headless" | "browser";
  readonly renderer?: RendererPreference;
  /** Already resolved by engine ("auto" never reaches render). Default "high". */
  readonly quality?: QualityLevel;
  readonly perspective?: "full3d" | "topDown" | "sideScroller";
}
/** Plugin "render". */
export interface RenderPlugin extends Plugin {
  /**
   * Browser mode only (undefined headless). Exists from creation, so `game.renderer` is available
   * synchronously: `backend` "none", `canvas` null and capture rejecting TAE2002 until start resolves.
   */
  readonly renderer?: Renderer;
  /**
   * Browser mode only: creates the canvas as the container's first child, loads the backend via
   * dynamic import, resolves when `renderer` is ready. TAE2001 if no backend works. `world` is the
   * Game's World (render Systems need its Resources and queries).
   */
  readonly start?: (world: World, container: HTMLElement) => Promise<void>;
  /** Browser mode: dispose GPU resources, remove the canvas. Engine calls it from stop(). */
  readonly stop?: () => void;
}
export function createRenderPlugin(options: RenderPluginOptions): RenderPlugin;
```

### 7.3 Render Systems (browser Games only)

| Phase     | System            | Order                  | Does                                                                                                                                                    |
| --------- | ----------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| postTick  | `render.snapshot` | after `core.hierarchy` | Per slot: previous ← current; current ← `transform` + `mesh.offset` (float64 `Float64Array(20)` per slot, no allocation).                               |
| preRender | `render.style`    | first                  | If `style.version` changed: refresh shared uniforms, lighting rig constants, material colors, camera constants.                                         |
| preRender | `render.sync`     | after `render.style`   | Per slot: interpolate by `alpha`, apply offset, `toOriginRelative`, write the Object3D; compare and swap geometry/material; `visible = !entity.hidden`. |
| preRender | `render.camera`   | after `render.sync`    | Active camera: aim point from the followed Entity's interpolated position, dead zone, look-ahead, spring (real Frame delta), `threeQuarterPose`.        |
| preRender | `render.lights`   | after `render.camera`  | `keyLightDirection` relative to the camera yaw; shadow camera follows the aim point; `selectNearestLights` enables the nearest `maxLocalLights`.        |
| preRender | `render.cull`     | after `render.lights`  | `isLayerVisible` per `mesh.layer` from the camera position (editor/debug layers only with the debug overlay on). Frustum culling is three.js.           |
| render    | `render.draw`     |                        | `renderer.render(scene, camera)`, then draws core DebugDraw buffers; updates `renderer.stats`.                                                          |

None of these Systems writes Component data (invariant 6).

> **Implementation note (review fixes).** `render.snapshot` carries the reserved trailing label
> `phaseEnd` (§3.8 note): members of `phaseEnd` run after every other System of their phase, so a
> Game's unordered `postTick` System that writes `transform` or `mesh.offset` always runs before
> the snapshot (no Tick of lag, no snap-back in zero-Tick Frames). A Game System must not order
> itself `after` `render.snapshot` (that is a cycle, TAE1101).

> **Implementation note (stream G).**
>
> - **Snapshot size.** `render.snapshot` stores `transform` **and** `mesh.offset` per state, as the
>   table says, so a slot holds `Float64Array(38)` (2 × 19 values: position 3, rotation 4, scale 3,
>   offset position 3, offset rotation 3, offset scale 3), not 20. The offset is interpolated too,
>   so Tick-rate tweens on it look smooth.
> - **"Debug overlay on".** Render cannot see engine's overlay toggle, and `RenderPluginOptions` has
>   no field for it, so `render.cull` shows the `editor`/`debug` layers while
>   `world.resource("debugDraw").enabled` is true (engine turns debug drawing on with `debug`).
> - **Camera delta.** `render.camera` springs with `time.realDelta`; in a `step()` Frame (real delta
>   0) it uses `time.delta` instead, so the camera also follows during automation stepping.
> - **Debug draw.** `render.draw` reads `debugDraw.buffers` (stream B's read side, §3.11 note).

### 7.4 Render sync contract (Components → Object3Ds)

- **Created.** `world.query({ with: ["transform", "mesh"] }).onEntityAdded` creates a `THREE.Mesh`
  and stores a slot in `Map<EntityId, Slot>`. Previous = current = the spawn state, so new Entities
  never interpolate from the origin. Geometry comes from a cache: unit geometry scaled by `size` for
  box, sphere, cylinder and cone, and keyed geometry (`shape|size|cornerRadius`) for roundedBox,
  capsule and torus. Materials come from a cache keyed `family|hex`.
- **Removed.** `onEntityRemoved` takes the object out of the Scene. Cached geometry and materials
  stay.
- **Compared every Frame.** The slot caches `shape`, `size`, `cornerRadius`, `color`, `family`,
  `castShadow`, `receiveShadow` and `layer`. A change swaps geometry or material, so edits from code,
  tweens, automation or the M08 inspector show up with no dirty flag.
- **Colors.** An unknown palette slot logs `TAE4002` as a warning (once per slot) and renders
  magenta `#FF00FF`.
- **Position.** `object.position = toOriginRelative(lerp(prev, curr, alpha) + rotate(offset.position), floatingOrigin.position)`,
  `quaternion = slerp(prevRot, currRot, alpha) * fromEulerDeg(offset.rotationDeg)`,
  `scale = transform.scale * size * offset.scale` (for unit geometries).
- **Writes outside Ticks.** If a Frame ran 0 Ticks and an Entity's live `transform` or
  `mesh.offset` differs from its slot's current snapshot (automation `set`, Level setup while paused,
  the M08 inspector), `render.sync` copies the live values into both previous and current, so the
  change shows at once with no interpolation. While the simulation runs normally the live values
  equal the snapshot, so the comparison only costs the read.
- **Never.** Nothing is read back from Object3Ds into Components.
- **Lights.** `light` Entities map to `PointLight`/`SpotLight` through the same hook pattern.
  Key, hemisphere and ambient lights are a fixed rig built from `style.lighting`.
- **Camera rig.** All Perspectives use the three-quarter rig in M01 (REN-03/REN-05 add the others).
  Spring velocity, the look-ahead filter and the dead-zone center are slot state in render. The rig
  snaps (no spring) when the active camera Entity changes, which includes every Level load. The
  followed Entity's position is its interpolated slot position when it has a render slot
  (`transform` + `mesh`), otherwise its live `transform.position`. A `follow` id that is null or not
  alive falls back to the camera Entity's own `transform`, then to the origin.

> **Implementation note (stream G).**
>
> - **Geometry.** Every cached geometry, keyed ones included, is normalized to the unit box
>   [-0.5, 0.5]³ after it is built at its real size, so `scale = transform.scale * size *
>   offset.scale` holds for **every** shape and the toon gradient reads object-local height the same
>   way for all of them. A `cylinder` with `cornerRadius > 0` is keyed too (a lathe with rounded rims,
>   as the `cornerRadius` doc "cylinder bevel" asks); with `cornerRadius` 0 it stays the unit
>   cylinder. Keyed geometries are reference counted and unused ones are disposed once more than 64
>   pile up, so a `size` tween cannot grow the cache without bound.
> - **Invariant 7.** `render_sync.ts` exports `placeObject(object, worldPosition, origin)`, the one
>   function that assigns `Object3D.position` (through `toOriginRelative`); the camera rig, the key
>   and local lights and the debug labels use it.
> - **Culling and hidden.** `render.cull` sets three.js `visible` (layer distance and the `hidden`
>   Component) instead of using three.js layers, so lights and shadow maps treat culled objects like
>   hidden ones.
> - **three.js types.** three.js 0.187 ships no TypeScript types and the import map pins no
>   `@types/three`, so `backend/three_types.ts` (type-only) describes the members the backend uses,
>   checked against `node_modules/three/src`. Other internal files beyond §2: `render_backend.ts`
>   (composes the backend, one method per System) and `color_resolver.ts` (magenta fallback).
>
> **Implementation note (review fixes).** "Cached geometry and materials stay" now means "stay for
> reuse": toon materials are reference counted like keyed geometries (`ToonMaterials.acquire` /
> `release`), and unused ones are disposed once more than 64 pile up, so palette changes (style
> overrides, preset switches, hex colors set by code) cannot grow the cache without bound. Removed or
> replaced local lights, and every light at backend disposal, are `dispose()`d, which frees their
> shadow map render targets. three.js 0.187's `Renderer.dispose()` is async (it awaits a pending
> `init()`); the backend calls it through `disposeRenderer`, which catches its rejection, so a
> failed init shows only TAE2001. Backend tests run against a stand-in three.js module
> (`backend/three_stand_in.ts`, test-only).
> New code **TAE2006 Renderer lost** (error, logged): after a successful start, the WebGPU device's
> `lost` promise (reason other than `destroyed`) or the canvas's `webglcontextlost` event logs it,
> so it reaches `__toyart.errors()`; recreating the backend is deferred. Debug lines upload only the
> segments written this Frame (`addUpdateRange`), unchanged labels skip the texture lookup, and label
> textures are evicted least recently used. Touch input reads the canvas rect once per pointerdown.

### 7.5 Toon material and Style Preset

- One TSL node material per `(family, hex)`, built on `MeshStandardNodeMaterial` with a custom
  lighting model (a TSL `LightingModel` subclass, principles.md §5) in `backend/toon_material.ts`.
  M01 uses `MeshStandardNodeMaterial` at every Quality Preset; `MeshPhysicalNodeMaterial` (sheen,
  clearcoat) arrives with STY-08. Every toon material shares one uniform group filled from
  `toonParamsFromStyle(style)`.
- The band layout is fixed (4 thresholds, 5 values, `bandCount`), so changing a preset or the band
  count never recompiles shaders.
- Diffuse is `mix(halfLambert(NdotL, wrap), bandRamp(...), toonMix)`. The wrap is the family's
  `wrap` if set, otherwise `shading.wrap`. On top of that come a shadow tint
  (`mix(white, shadowTint, shadowStrength)` in shadowed or unlit areas, floored at `minBrightness`),
  a specular blob (smoothstep at the threshold), a fresnel rim (`rim.*`) and the OKLab gradient
  offsets.
- Per material inputs are `toonSurfaceFromStyle(...)` only.
- **Backend.** `WebGPURenderer` with `forceWebGL: true` when `renderer` is `"webgl2"` (or
  `?renderer=webgl2`). `"auto"` lets three.js fall back to WebGL2 when WebGPU is unavailable.
  `"webgpu"` never falls back (`TAE2001` on failure). DPR cap and shadow map size come from
  `qualitySettings(quality)`. Resize uses `ResizeObserver` on the container.
- **Capture.** `capturePixels()` renders the current state into an offscreen target of the requested
  size (same camera, aspect from the size) and reads it back asynchronously; `capture()` passes the
  pixels to `encodePng`. Failure → `TAE2005`.

> **Implementation note (stream G).**
>
> - **Shading formulas** (`backend/toon_material.ts`, following principles.md §3.4, §5–§7): the
>   shadow factor `s = 1 - keyShadow · keyWrapped` comes from the key light only (marked through
>   `userData`); the tint is the linear `shadowTint` divided by its brightest channel; the floor is
>   `albedo · (ambient + hemisphere + key color · intensity) · minBrightness`. The specular blob and
>   the rim are added after the floor, the rim masked by `smoothstep(-0.2, 0.4, keyN·L)`. The OKLab
>   gradient shifts lightness by `mix(bottom, top, height)` (hue shift arrives with STY-02). Unused
>   band thresholds are padded with 1 and unused band values repeat the last value, so the shader
>   needs no `bandCount` branch. The `emissive` family also sets the material's emissive color.
> - **Capture.** Implemented with `renderer.setOutputRenderTarget(target)`, which runs the normal
>   output pass (Neutral tone mapping, sRGB) at pixel ratio 1; WebGL2 readback rows are flipped so
>   `rgba` is top row first on both backends. Sizes above 8192 px per side reject with `TAE2005`.
> - **Not in M01.** The key light's shadow camera follows the aim point and fits the visible area
>   plus 4 m, but is not snapped to shadow-map texels yet (possible shimmer while the camera moves).
> - **Verified in a browser** with a throwaway harness (not in the repo) on Chromium WebGL2
>   (SwiftShader) and headless Edge WebGPU: all seven shapes, soft and toon shading, shadows, a
>   local light, debug lines and labels, `capturePixels` and `capture` on both backends, and
>   `"webgpu"` without an adapter rejecting with `TAE2001`.

---

## 8. `@toyart/engine` (CORE-15, CORE-16, DEV-08, DEV-17)

### 8.1 Options

```ts
// src/game_options.ts
/** How a Game World is viewed and constrained (CONTEXT.md). Replaces the stub's `mode`/`GameMode`. */
export type Perspective = "full3d" | "topDown" | "sideScroller";

interface GameOptionsBase {
  /** Your Plugins. Engine Plugins are always registered first. */
  readonly plugins?: readonly Plugin[];
  /** Level loaded by start(). */
  readonly level?: LevelDefinition;
  /** Game Seed. Default 1, so runs are reproducible unless you choose otherwise. `?seed=` overrides in browsers. */
  readonly seed?: Seed;
  /** Default 60. */
  readonly tickRate?: number;
  /** Default 5. */
  readonly maxCatchUpTicks?: number;
  /** Default "full3d". M01 uses the three-quarter camera rig for every Perspective. */
  readonly perspective?: Perspective;
  /** Default "diorama". */
  readonly style?: StylePresetId | StylePreset;
  readonly styleOverrides?: readonly StyleOverride[];
  readonly input?: InputOptions;
  /** Default: "throw" headless, "pause" in browsers. */
  readonly onSystemError?: SystemErrorPolicy;
  /**
   * Schema validation of spawn/add/emit. Default: true headless and in dev builds, false in production builds.
   * "Dev build" everywhere in this document means `import.meta.env?.DEV !== false` (Vite sets it; outside Vite it counts as dev).
   */
  readonly validate?: boolean;
  /** Initial log levels, e.g. { "*": "info", render: "debug" }. Default { "*": "info" } (headless: { "*": "warn" }). */
  readonly log?: Readonly<Record<string, LogLevel>>;
}
export interface BrowserGameOptions extends GameOptionsBase {
  readonly headless?: false;
  /** Element or CSS selector for the canvas and the Overlay. TAE9001 if not found. */
  readonly container: HTMLElement | string;
  /** Default "auto". `?renderer=` overrides. */
  readonly renderer?: RendererPreference;
  /** Default "auto": "low" on touch devices, otherwise "high". */
  readonly quality?: "auto" | "low" | "medium" | "high";
  /** Debug overlay (F3) and debug drawing. Default: dev builds (Vite import.meta.env.DEV). `?debug=1|0` overrides. */
  readonly debug?: boolean;
  /** Install window.__toyart. Default: `debug`; `?automation=1` forces it on (dev or automation builds only, §8.5). */
  readonly automation?: boolean;
  /** Read ?renderer ?seed ?log ?debug ?automation. Default true. */
  readonly urlOptions?: boolean;
  /** Game server URL; unused until M06. Default: same origin. */
  readonly serverUrl?: string;
  /** Asset ID of the first Level; reserved until M04 (ignored with a debug log in M01). */
  readonly startLevel?: string;
  /** Allow F1 Edit Mode (dynamic import). Default false until the editor exists. */
  readonly editor?: boolean;
}
export interface HeadlessGameOptions extends GameOptionsBase {
  /** No DOM, renderer, devices or animation frame: deno test, workers, tools and AI agents. */
  readonly headless: true;
}
```

### 8.2 Game handles

```ts
// src/game.ts
export type GameState = "created" | "running" | "stopped";

interface GameBase {
  readonly world: World;
  readonly registry: RegistryView;
  /** Resource "time": read, setScale, pause, resume. */
  readonly time: TimeControl;
  /** Read input and inject Actions/Axes. */
  readonly input: GameInput;
  /** Resource "style". */
  readonly style: StyleState;
  /** world.events. */
  readonly events: EventBus;
  /** new SeededRandom(deriveSeed(seed, "game")). */
  readonly random: SeededRandom;
  /** Logger, category "game". */
  readonly log: Logger;
  /** The automation API (also installed as window.__toyart in browser Games when enabled). */
  readonly automation: ToyArtAutomation;
  readonly state: GameState;
  /** Browser: mount, create the renderer, attach devices, load options.level, start the loop. Headless: load options.level. */
  start(): Promise<void>;
  /** Stop the loop, detach devices, dispose GPU resources, run Plugin disposers. Later calls throw TAE9003. */
  stop(): void;
  /** The stepping contract (§3.9). Synchronous in every Game. */
  step(ticks?: number): void;
  /** One Frame with this real delta (tests of catch-up and time scale). */
  advance(realDeltaSeconds: number): FrameReport;
  /** Despawn every Entity, spawn the Level's entities, run its setup. Outside phases only (TAE1110). */
  loadLevel(level: LevelDefinition): Promise<void>;
  setSystemEnabled(name: string, enabled: boolean): void;
  /** The resolved System order table (§3.8). */
  printSystems(): string;
}
export interface HeadlessGame extends GameBase {
  readonly kind: "headless";
}
export interface BrowserGame extends GameBase {
  readonly kind: "browser";
  readonly renderer: Renderer;
  readonly debug: { overlay: boolean; readonly draw: DebugDraw };
  /** Dynamic import of @toyart/editor. TAE9002 when options.editor is false. */
  openEditor(): Promise<void>;
}
export type Game = BrowserGame | HeadlessGame;

export function createGame(options: HeadlessGameOptions): HeadlessGame;
export function createGame(options: BrowserGameOptions): BrowserGame;
```

```ts
// src/level.ts (moves to @toyart/world in M04 with the same signature)
export interface LevelContext {
  /** new SeededRandom(deriveSeed(world.seed, "level", level.name)). */
  readonly random: SeededRandom;
  /** Category "level". */
  readonly log: Logger;
}
export interface LevelDefinition {
  /** camelCase. */
  readonly name: string;
  readonly doc?: string;
  /** Spawned in order before setup. The future Level JSON `entities` array, unchanged. */
  readonly entities?: readonly SpawnData[];
  /** Runs after `entities`, outside phases (changes apply at once): references, tweens, seeded placement. */
  readonly setup?: (world: World, ctx: LevelContext) => void;
}
export function defineLevel(definition: LevelDefinition): LevelDefinition;
```

`loadLevel` validates every entry before spawning anything. Invalid entries throw one `TAE1003` whose
`details.level` names the Level and whose problem paths look like `entities[3].mesh.shape`.

### 8.3 Wiring (`createGame`)

1. **Resolve options.** Apply defaults. In browsers with `urlOptions`, read `?renderer`, `?seed`
   (uint32), `?log=cat:level,*:level`, `?debug=1|0` and `?automation=1`. An invalid value logs
   `TAE9004` and is ignored. `quality: "auto"` resolves here: `"low"` when
   `matchMedia("(pointer: coarse)").matches`, otherwise `"high"`. Apply `log` with `setLogLevel`.
2. **Collect Plugins**, in order:
   - `createStylePlugin({ style, overrides: styleOverrides })`;
   - `createInputPlugin({ ...input, devices: headless ? "none" : "browser" })`;
   - `animationPlugin`;
   - `createRenderPlugin({ mode: headless ? "headless" : "browser", renderer, quality, perspective })`;
   - the engine Plugin, name `"engine"` (browser: System `engine.overlay` in `postRender`; headless:
     no Systems);
   - then `options.plugins`.
3. `createSimulation({ seed, tickRate, maxCatchUpTicks, plugins, validate, onSystemError, debugDraw: debug })`.
   This registers `corePlugin` first, freezes the registry, resolves the schedule (ordering errors
   throw here), creates Resources and runs Plugin setups.
4. Build the Game object (`game.input = getGameInput(world)`, `game.style = world.resource("style")`,
   `game.time = world.resource("time")`) and `createAutomation(game)`. Return synchronously with
   state `"created"`.
5. **`start()`, browser:**
   - resolve `container` (`TAE9001`);
   - `await renderPlugin.start(world, container)`, which creates the canvas and loads three.js via
     dynamic import (`game.renderer` is `renderPlugin.renderer`, the same object from creation on);
   - engine creates the Overlay root `div[data-toyart-overlay]` (absolutely positioned over the
     canvas) in the container; M05's `@toyart/ui` takes it over;
   - `detachDevices = attachDevices(world, { keyboard: window, pointer: game.renderer.canvas, overlay,
     getGamepads: () => navigator.getGamepads(), isTouchDevice })`;
   - install `window.__toyart` if automation is on;
   - `await loadLevel(options.level)` if given;
   - start the `requestAnimationFrame` loop (`advance(rafDelta)`; a hidden tab pauses rAF, and the
     catch-up cap absorbs the gap);
   - state becomes `"running"`.
6. **`start()`, headless:** `await loadLevel(options.level)` if given; state becomes `"running"`.
   There is never a loop: time advances only through `step`/`advance`.
7. **`stop()`:** cancel rAF, `detachDevices()`, remove `window.__toyart` and the Overlay root,
   `renderPlugin.stop()`, `simulation.dispose()`; state becomes `"stopped"`. Any Game method after
   `stop()` throws `TAE9003`; a second `start()` throws `TAE9006`.

`loadLevel(level)` despawns every Entity (also ones spawned by Plugin setups), flushes, spawns
`level.entities` in order, runs `level.setup`, and keeps Resources and unread events as they are.

What headless does differently:

| Aspect              | Browser Game                               | Headless Game                                             |
| ------------------- | ------------------------------------------ | --------------------------------------------------------- |
| `renderer`          | `Renderer`                                 | no property (compile error)                               |
| render Plugin       | components + render Systems                | components only (Level data validates; no render Systems) |
| input               | DOM devices + injection                    | injection only                                            |
| loop                | rAF calls `advance`; `step` also available | only `step` / `advance`                                   |
| overlay, debug draw | per `debug`                                | off                                                       |
| automation          | `game.automation` + `window.__toyart`      | `game.automation` (`capture` rejects with `TAE2002`)      |
| `onSystemError`     | `"pause"`                                  | `"throw"`                                                 |
| validation          | dev builds                                 | on                                                        |
| URL options         | read                                       | ignored                                                   |

`printSystems()` therefore differs: headless lists no `render.*` or `engine.overlay` Systems.

### 8.4 Debug overlay (DEV-08)

`engine.overlay` (`postRender`) owns a small HTML panel in the Overlay root, toggled with **F3** or
`game.debug.overlay`. It shows FPS, frame ms (mean over 0.5 s), Ticks in the last Frame, dropped
Ticks, backend (`WebGPU` / `WebGL2`), Entity count, draw calls, triangles and JS heap MB (only where
`performance.memory` exists). It writes the DOM at most 4 times per second. The backend label element
has `data-toyart-overlay-backend` so e2e tests can read it. DEV-08's frame-time graph, network stats
and Chunk states arrive with the features they display (owner decision: trim accepted; see §17).

> **Implementation note (review fixes).** `game.debug.overlay` reads the overlay's own state
> while it exists, so it reports F3 toggles (`dev/debug_handle.ts`).

### 8.5 Automation API (`window.__toyart`, DEV-17)

**Gating (owner decision).** `window.__toyart` and the `?debug` / `?automation` URL options are
honored only in dev builds (`import.meta.env.DEV`) or when the build sets
`VITE_TOYART_AUTOMATION=true` (the e2e build does). Production builds ignore them by default: no
`window.__toyart` is installed and those two URL options are ignored (an explicit
`createGame({ automation: true })` or `debug: true` in code still applies). `game.automation` exists
in every Game, because it is plain API on the handle and needs no global.

> **Implementation note (review fixes).** The gating is unit-tested on the whole chain:
> `resolveBrowserOptions(options, flags, search)` takes the build flags, and
> `resolve_options_test.ts` checks the production combination (no automation, no debug, no
> validation, `?automation=1&debug=1` ignored) and `buildFlagsFromEnv`. `deno task check:bundle`
> (run by `ci` right after `build`) fails if the plain production bundle still contains
> `import.meta.env`, a `DEV:!0` env object or `VITE_TOYART_AUTOMATION` set to "true". Caveat:
> "outside Vite counts as dev", so a production bundle made by a tool that does not replace
> `import.meta.env` honors `?automation`/`?debug` and installs `window.__toyart`; such a tool
> must define `import.meta.env.DEV` as `false`. The sandbox puts `game` on `globalThis` only when
> `window.__toyart` was installed, after `start()` resolved, and logs a failed start as text.

Everything that crosses the API is JSON (Playwright `evaluate`). Every result is a copy. Entity ids
are plain numbers here.

```ts
// src/automation.ts
export interface AutomationState {
  readonly ready: boolean; // start() finished
  readonly state: GameState;
  readonly paused: boolean;
  readonly tick: number;
  readonly frame: number;
  readonly timeScale: number;
  readonly backend: "webgpu" | "webgl2" | "none";
  readonly entityCount: number;
  readonly fps: number;
}
export interface CaptureResult {
  readonly dataUrl: string; // "data:image/png;base64,..."
  readonly width: number;
  readonly height: number;
  /** From the raw pixels. distinctColors counts 5-bit-per-channel colors, capped at 4096. */
  readonly stats: {
    readonly meanLuma: number;
    readonly lumaStdDev: number;
    readonly distinctColors: number;
  };
}
export interface ToyArtAutomation {
  readonly version: 1;
  state(): AutomationState;
  pause(): void;
  resume(): void;
  /** TAE1106 outside 0..4. */
  setTimeScale(scale: number): void;
  /** The stepping contract (§3.9); returns the state afterwards. */
  step(ticks?: number): AutomationState;
  /** Ids of matching Entities in ascending id (spawn) order. Unknown Component names throw TAE1001. */
  find(
    filter?: {
      readonly with?: readonly string[];
      readonly without?: readonly string[];
      readonly name?: string;
    },
  ): number[];
  /** JSON copy of one Component, or null if the Entity lacks it. An id that is not alive throws TAE9005. */
  get(entity: number, component: string): unknown;
  /** JSON copy of the whole Entity (`id` plus every Component), or null if the id is not alive. */
  entity(entity: number): Record<string, unknown> | null;
  /** Deep-merge `patch` into a Component (adds it if missing); validated (TAE1003). Applied immediately (outside phases). */
  set(entity: number, component: string, patch: Record<string, unknown>): void;
  /** Same signatures as game.input (names checked at runtime: TAE3001). */
  readonly input: {
    press(action: ActionName, options?: InjectOptions): void;
    release(action: ActionName): void;
    setAxis<K extends AxisName>(axis: K, value: AxisValue<K>, options?: InjectOptions): void;
    clear(): void;
  };
  /**
   * `pixels = await renderer.capturePixels(options)`, stats from `pixels`, then `encodePng(pixels)`
   * as a data URL: one render, the same path as `renderer.capture()`. Headless or not ready: rejects
   * with TAE2002.
   */
  capture(options?: CaptureOptions): Promise<CaptureResult>;
  /** game.printSystems(). */
  systems(): string;
  /** Registry snapshot: Components with schemas, Systems in order, Resources, events, Behaviors. */
  registry(): unknown;
  /** Recent log records (ring buffer of 500), oldest first. */
  logs(
    filter?: { readonly level?: LogLevel; readonly category?: string; readonly code?: string },
  ): LogRecord[];
  /**
   * Since createGame: every log record at warn/error that carries a code (System failures under
   * "pause"/"log", TAE1105, TAE2003, ...) plus every ToyArtError thrown by an automation method.
   */
  errors(): {
    readonly code: string;
    readonly level: "warn" | "error";
    readonly message: string;
    readonly details: Record<string, unknown>;
  }[];
  setLogLevel(category: string, level: LogLevel): void;
}
declare global {
  interface Window {
    /** Present in browser Games with automation on. */
    __toyart?: ToyArtAutomation;
  }
}
```

### 8.6 `packages/engine/mod.ts` exports (game code imports nothing else)

- **engine:** `createGame, defineLevel, LevelDefinition, LevelContext, Game, BrowserGame,
  HeadlessGame, GameState, BrowserGameOptions, HeadlessGameOptions, Perspective, ToyArtAutomation,
  AutomationState, CaptureResult, engineInfo`.
- **core:** everything in §3.13 except `createSimulation` and `corePlugin` (engine and core tests
  import those from `@toyart/core`). `PackageInfo` and the `*Info` constants stay re-exported as in
  the stub (see the last line of this section).
- **style:** `StylePreset, StyleOverride, StylePresetId, StyleState, MaterialFamilyId,
  MATERIAL_FAMILIES, dioramaPreset, resolveColor, validateStylePreset`.
- **input:** `InputActions, InputAxes, ActionName, AxisName, AxisValue, Binding, KeyCode, Input,
  GameInput, InjectOptions, InputOptions, defaultInputOptions`.
- **animation:** `tween, tweenSequence, cancelTweens, ease, EASE_NAMES, EaseName, TweenOptions,
  TweenTarget, TweenData, Tweens, TweenFinished, NumericPath`.
- **render:** `Mesh, Camera, Light, Renderer, RenderStats, CaptureOptions, CapturedPixels,
  RendererPreference`.

The stub's per-package `*Info` re-exports stay until the packages they describe have real APIs.

> **Implementation note (stream H).** Choices the contract left open, and small deviations:
>
> - **Review fixes (lifecycle).** `stop()` called inside a phase (a System, a query hook) records
>   the stop, pauses the clock (the running Frame's catch-up ends after the current Tick) and
>   finishes when the `step()`/`advance()` that ran it returns, so Plugin disposers and the log
>   book release always run; the browser loop never re-arms `requestAnimationFrame` once stopped.
>   The loop caps a Frame's real delta at 0.25 s and gives the first Frame after the page becomes
>   visible again delta 0 (`visibilitychange`), so frame Systems never see a multi-minute `dt`
>   and tab switches log no TAE1105. A start that fails after the renderer started also calls
>   `renderPlugin.stop()` (canvas and GPU device removed); render's `start()` creates a new backend
>   on retry. The log book JSON-copies each record when it is stored, so `logs()` shows the values
>   at the time of the call.
> - **Files.** Besides the §2 files, engine has internal `src/build_flags.ts` (`isDevBuild`,
>   `isAutomationBuild`, `devToolsAllowed`; reads the literal `import.meta.env` so Vite replaces
>   it), `src/log_book.ts` (the 500-record ring buffer and the error list behind `logs()`/`errors()`),
>   `src/testing/engine_test_plugin.ts` (test Plugin, prefix `engineTest`), and the tests
>   `create_game_test.ts`, `automation_test.ts`, `url_options_test.ts` and
>   `dev/debug_overlay_test.ts` (pure rows; the DOM panel is covered by `hello.e2e.ts`).
> - **Lifecycle.** `start()` after `stop()` throws TAE9003 (any method after stop); a second
>   `start()` while created/running throws TAE9006. A `start()` that fails (TAE9001, TAE2001, an
>   invalid Level) rolls back what it attached and may be called again. `stop()` during a pending
>   `start()` makes `start()` resolve without starting the loop.
> - **Browser globals.** The keyboard target, `navigator.getGamepads` and `window.__toyart` use
>   `container.ownerDocument.defaultView` (the container's window), not the global `window`
>   (`deno lint`'s `no-window` rule; also correct inside iframes). A container whose computed
>   `position` is `static` gets `position: relative`, so the Overlay root covers the canvas.
> - **Debug overlay.** Visible at `start()` when `debug` is on; F3 is bound only when `debug` is
>   on; `game.debug.overlay = true` shows it in any browser Game. Values: `renderer.stats` (FPS and
>   frame ms are already 0.5 s means), Ticks = `time.tick` difference between consecutive
>   `engine.overlay` runs, dropped = `time.droppedTicks`. Each value element carries
>   `data-toyart-overlay-<key>` (`fps`, `frame-ms`, `ticks`, `dropped`, `backend`, `entities`,
>   `draw-calls`, `triangles`, `heap`).
> - **URL options.** `?automation` accepts only `1`; `?debug` accepts `1`/`0`; `?seed` only
>   digits (0..4294967295). In production builds without `VITE_TOYART_AUTOMATION=true`, `?debug` and
>   `?automation` are ignored with a `debug` log (not TAE9004, since they are valid). `?log` levels
>   are applied over `options.log` (or its default).
> - **Levels.** `loadLevel` validates Level data even when `validate` is false. An unknown
>   Component name throws TAE1001 (site `Level "<name>" entities[i]`) before data problems are
>   collected into one TAE1003.
> - **Automation.** `logs({ level })` is a minimum level. The logger is process-wide, so a Game's log
>   book also records other Games' records in the same process (tests); each book is released by
>   `stop()`. `errors()` keeps the latest 500 entries. `set` validates the merged copy first, then
>   merges into the live Component object (references held by Systems and render stay valid) or
>   adds a missing Component with `world.add`; inside a phase it throws TAE1110. `capture` raises
>   TAE2002 itself for headless Games (reason `headless`) with `renderErrors` imported from
>   `@toyart/render` (review fix: every package's `mod.ts` exports its catalog, see §11).
>   Luma is Rec. 709 (0..255); `distinctColors` counts 5-bit RGB colors, alpha ignored.
> - **Headless log default.** `{ "*": "warn" }` is applied with `setLogLevel`, which is
>   process-wide (engine tests put `"*"` back to `"info"`).

---

## 9. Seeded random (CORE-10): identical in TS and C#

### 9.1 Choices

- **Generator: xoshiro128\*\*** (Blackman and Vigna). It has 128 bits of state and uses only 32-bit
  xor, shift, rotate and `Math.imul`, so TS needs no BigInt. The C# port is unchecked `uint`
  arithmetic with `BitOperations.RotateLeft`. It passes BigCrush, has a period of 2^128 − 1, and
  published reference outputs exist; our port reproduces them for state `{1,2,3,4}`. PCG32 and
  SplitMix64 were rejected because they need 64-bit multiplies (BigInt in TS). Mulberry32 was
  rejected because its 32-bit state is too small.
- **Seeding** from a uint32 Seed: `x += 0x9E3779B9` four times, each output passed through the
  murmur3 `fmix32` finalizer. `fmix32` is a bijection and the four inputs are distinct, so the state
  is never all zero.
- **`deriveSeed(seed, ...parts)`** is MurmurHash3_x86_32 over a canonical byte encoding of the
  parts, with the parent Seed as the hash seed. Every part is a sequence of little-endian 32-bit
  words:

| Part                                       | Words                                                         |
| ------------------------------------------ | ------------------------------------------------------------- |
| integer `n` (safe integer, both languages) | `1`, `low32(n)`, `high32(n)` (two's complement int64)         |
| string (well-formed UTF-16 → UTF-8)        | `2`, `byteLength`, UTF-8 bytes zero-padded to a multiple of 4 |

- The type tags and length prefixes make `("ab","c")` ≠ `("a","bc")` and `1` ≠ `"1"`.
- A number that is not a safe integer (`Number.isSafeInteger`; in C#, a `long` outside ±(2^53 − 1))
  throws `TAE1301`.
- A string with a lone surrogate throws `TAE1302`. TS checks `String.prototype.isWellFormed`; C#
  uses a strict `UTF8Encoding(false, true)`.
- Hierarchical use: `deriveSeed(deriveSeed(worldSeed, "chunk", cx, cz), "trees")`.
- Engine conventions:
  - `game.random` uses `deriveSeed(seed, "game")`;
  - System `ctx.random` uses `deriveSeed(seed, "system", fullName)`, so adding a System never shifts
    another System's sequence;
  - Plugin setup uses `deriveSeed(seed, "plugin", name)`;
  - Level setup uses `deriveSeed(seed, "level", name)`.
- **Critical Generators** use only `+ − * /` and `Math.sqrt` on doubles. `Math.sin`, `exp` and
  similar functions are not bit-identical across runtimes.

### 9.2 Reference TS (normative; `murmur3.ts`, `derive_seed.ts`, `seeded_random.ts`)

```ts
const TWO_POW_32 = 4294967296;
const rotl = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;

export function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** MurmurHash3_x86_32 (standard; matches the published vectors in §9.5). */
export function murmur3(bytes: Uint8Array, seed: number): number {
  let h = seed >>> 0;
  const nblocks = bytes.length >>> 2;
  for (let i = 0; i < nblocks; i++) {
    const o = i * 4;
    let k = bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24);
    k = Math.imul(k, 0xcc9e2d51);
    k = rotl(k, 15);
    k = Math.imul(k, 0x1b873593);
    h ^= k;
    h = rotl(h, 13);
    h = (Math.imul(h, 5) + 0xe6546b64) >>> 0;
  }
  let k = 0;
  const t = nblocks * 4;
  switch (bytes.length & 3) {
    case 3:
      k ^= bytes[t + 2] << 16; // falls through
    case 2:
      k ^= bytes[t + 1] << 8; // falls through
    case 1:
      k ^= bytes[t];
      k = Math.imul(k, 0xcc9e2d51);
      k = rotl(k, 15);
      k = Math.imul(k, 0x1b873593);
      h ^= k;
  }
  h ^= bytes.length;
  return fmix32(h);
}

/** Seed: uint32 (other numbers are normalized with >>> 0). */
export type Seed = number;
/** A safe integer or a well-formed string. */
export type SeedPart = number | string;

/** Hierarchical Seed. Production code streams the words into the hash without building a buffer (one rest array only). */
export function deriveSeed(seed: Seed, ...parts: SeedPart[]): Seed {
  const words: number[] = [];
  for (const part of parts) {
    if (typeof part === "number") {
      if (!Number.isSafeInteger(part)) throw coreErrors.invalidSeedPart({ part }); // TAE1301
      words.push(1, part >>> 0, Math.floor(part / TWO_POW_32) >>> 0);
    } else {
      if (!part.isWellFormed()) throw coreErrors.invalidSeedString({ part }); // TAE1302
      const b = new TextEncoder().encode(part);
      words.push(2, b.length);
      for (let i = 0; i < b.length; i += 4) {
        words.push(
          (b[i] | ((b[i + 1] ?? 0) << 8) | ((b[i + 2] ?? 0) << 16) | ((b[i + 3] ?? 0) << 24)) >>> 0,
        );
      }
    }
  }
  const bytes = new Uint8Array(words.length * 4);
  const view = new DataView(bytes.buffer);
  words.forEach((w, i) => view.setUint32(i * 4, w, true));
  return murmur3(bytes, seed >>> 0);
}

/** xoshiro128** PRNG. Identical sequences to ToyArtEngine.Server.Generation.SeededRandom. */
export class SeededRandom {
  #s0 = 0;
  #s1 = 0;
  #s2 = 0;
  #s3 = 0;
  /** The Seed this generator was created from (fromState: 0). */
  readonly seed: Seed;
  constructor(seed: Seed) {
    this.seed = seed >>> 0;
    let x = this.seed;
    const s = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      x = (x + 0x9e3779b9) >>> 0;
      s[i] = fmix32(x);
    }
    [this.#s0, this.#s1, this.#s2, this.#s3] = s;
  }
  /** Resume from saved state words. */
  static fromState(state: readonly [number, number, number, number]): SeededRandom;
  getState(): [number, number, number, number];
  setState(state: readonly [number, number, number, number]): void;
  /** Next raw uint32. */
  nextUint32(): number {
    const result = Math.imul(rotl(Math.imul(this.#s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (this.#s1 << 9) >>> 0;
    this.#s2 = (this.#s2 ^ this.#s0) >>> 0;
    this.#s3 = (this.#s3 ^ this.#s1) >>> 0;
    this.#s1 = (this.#s1 ^ this.#s2) >>> 0;
    this.#s0 = (this.#s0 ^ this.#s3) >>> 0;
    this.#s2 = (this.#s2 ^ t) >>> 0;
    this.#s3 = rotl(this.#s3, 11);
    return result;
  }
  /** [0, 1): nextUint32() / 2^32 (exact in both languages). */
  float(): number {
    return this.nextUint32() / TWO_POW_32;
  }
  /** [min, max): min + float() * (max - min). */
  range(min: number, max: number): number {
    return min + this.float() * (max - min);
  }
  /** Integer in [min, max], both inclusive, int32 bounds, unbiased (rejection). TAE1303 if min > max or not int32. */
  int(min: number, max: number): number {
    const n = max - min + 1;
    if (n === TWO_POW_32) return min + this.nextUint32();
    const limit = TWO_POW_32 - (TWO_POW_32 % n);
    let r = this.nextUint32();
    while (r >= limit) r = this.nextUint32();
    return min + (r % n);
  }
  /** float() < probability. */
  chance(probability: number): boolean {
    return this.float() < probability;
  }
  /** items[int(0, length - 1)]; TAE1303 when empty. */
  pick<T>(items: readonly T[]): T;
  /** r = float() * sum (left to right); subtract weights in order; first index where r < 0; rounding fallback = last positive weight. TAE1303 for negative/no positive weights. */
  weightedIndex(weights: readonly number[]): number;
  /** Fisher-Yates in place: i from length-1 down to 1, j = int(0, i). Returns `items`. */
  shuffle<T>(items: T[]): T[];
  /** New independent generator from this generator's Seed (not its position): new SeededRandom(deriveSeed(this.seed, ...parts)). */
  derive(...parts: SeedPart[]): SeededRandom;
}
```

### 9.3 C# (`ToyArtEngine.Server`, namespace `ToyArtEngine.Server.Generation`, Native AOT safe)

```cs
/// <summary>xoshiro128** PRNG; bit-identical to @toyart/core SeededRandom (shared vectors).</summary>
public sealed class SeededRandom
{
    public SeededRandom(uint seed);
    public static SeededRandom FromState(uint s0, uint s1, uint s2, uint s3);
    public uint Seed { get; }
    public (uint S0, uint S1, uint S2, uint S3) GetState();
    public uint NextUInt32();
    /// <summary>[0, 1): NextUInt32() / 4294967296.0.</summary>
    public double NextFloat();
    /// <summary>[min, max): min + NextFloat() * (max - min). Never fused into an FMA.</summary>
    public double Range(double min, double max);
    /// <summary>[min, max] inclusive, unbiased; long arithmetic internally.</summary>
    public int Int(int min, int max);
    public bool Chance(double probability);
    public T Pick<T>(IReadOnlyList<T> items);
    public int WeightedIndex(ReadOnlySpan<double> weights);
    public void Shuffle<T>(Span<T> items);
    public SeededRandom Derive(params ReadOnlySpan<SeedPart> parts);
}

/// <summary>An integer (safe-integer range) or a well-formed string part of a derived Seed.</summary>
public readonly record struct SeedPart
{
    public static implicit operator SeedPart(int value);
    public static implicit operator SeedPart(uint value);
    public static implicit operator SeedPart(long value);   // |value| > 2^53-1 throws ToyArtException TAE1301 at derive time
    public static implicit operator SeedPart(string value); // lone surrogate throws TAE1302 at derive time
}

public static class SeedDerivation
{
    /// <summary>MurmurHash3_x86_32 over the canonical part encoding, seeded with <paramref name="seed"/>.</summary>
    public static uint DeriveSeed(uint seed, params ReadOnlySpan<SeedPart> parts);
}

public static class MurmurHash3
{
    public static uint Hash32(ReadOnlySpan<byte> bytes, uint seed);
}
```

### 9.4 Vector file and tests

- The file `packages/core/src/random/random_vectors.v1.json` (§9.5) is the single source.
- TS: `seeded_random_test.ts` and `derive_seed_test.ts` import it with `with { type: "json" }`, so no
  read permission is needed.
- C#: `ToyArtEngine.Server.Tests.csproj` links it:
  `<None Include="..\..\..\packages\core\src\random\random_vectors.v1.json" Link="TestData\random_vectors.v1.json" CopyToOutputDirectory="PreserveNewest" />`.
  `SeededRandomVectorTests` and `SeedDerivationTests` read it with `System.Text.Json`.
- Both sides assert every array in the file, plus the two error cases.
- A change to the algorithm needs a new file (`.v2.json`) and a new ADR. The v1 file is never
  edited, only extended with new cases computed by the reference code.

### 9.5 `random_vectors.v1.json` (computed with the §9.2 reference on Deno 2.9.5)

The murmur3 and xoshiro reference entries match the published MurmurHash3_x86_32 and
xoshiro128\*\* reference outputs. Everything else was computed by the reference implementation.
`seeds[].state` is the state after seeding, before the first `nextUint32`. Every list starts from a
fresh `new SeededRandom(seed)`. `derive` advances the parent `advanceParentBy` times first, to show
that `derive` uses the parent's Seed, not its position. Every value below was re-run from the §9.2
reference on Deno 2.9.5 during the contract review and matched.

```json
{
  "algorithm": "xoshiro128** | seeding: x += 0x9E3779B9, s[i] = fmix32(x), 4 times | deriveSeed: MurmurHash3_x86_32 over tagged LE words",
  "version": 1,
  "murmur3": [
    { "utf8": "", "seed": 0, "hash": "0x00000000" },
    { "utf8": "", "seed": 1, "hash": "0x514E28B7" },
    { "utf8": "", "seed": 4294967295, "hash": "0x81F16F39" },
    { "utf8": "test", "seed": 0, "hash": "0xBA6BD213" },
    { "utf8": "Hello, world!", "seed": 1234, "hash": "0xFAF6CDB3" },
    { "utf8": "The quick brown fox jumps over the lazy dog", "seed": 0, "hash": "0x2E4FF723" }
  ],
  "xoshiroState1234": {
    "state": [1, 2, 3, 4],
    "nextUint32": [11520, 0, 5927040, 70819200, 2031721883, 1637235492]
  },
  "seeds": [
    {
      "seed": 0,
      "state": ["0x92CA2F0E", "0x3CD6E3F3", "0x1B147DCC", "0x4C081DBF"],
      "nextUint32": [
        3809008728,
        1133695204,
        53579671,
        2891528803,
        139681546,
        2203266335,
        104831812,
        1587294886
      ]
    },
    {
      "seed": 1,
      "state": ["0x96A0F96B", "0x12BC8390", "0x971E9964", "0x79ADC7E7"],
      "nextUint32": [
        2442144158,
        3238099751,
        3819917871,
        2104621829,
        2021136066,
        4223536128,
        1515984730,
        2298887649
      ]
    },
    {
      "seed": 42,
      "state": ["0x3805EA2C", "0xEB5CD984", "0x1327AACB", "0xC5BA443D"],
      "nextUint32": [
        2837322924,
        544945897,
        479756282,
        3500138142,
        339756180,
        113173290,
        65323186,
        1112262688
      ]
    },
    {
      "seed": 4294967295,
      "state": ["0x36DEB503", "0xFC2FB9B6", "0x2994C1B5", "0x6A06E134"],
      "nextUint32": [
        835879718,
        1921286648,
        2356205009,
        1885780724,
        980451116,
        1053911718,
        3677392737,
        2464361898
      ]
    }
  ],
  "float": {
    "seed": 42,
    "values": [0.6606157226487994, 0.12688010395504534, 0.11170196393504739, 0.8149394164793193]
  },
  "range": {
    "seed": 42,
    "min": 2.5,
    "max": 7.25,
    "values": [5.637924682581797, 3.1026804937864654, 3.030584328691475, 6.370962228276767]
  },
  "int": [
    { "seed": 42, "min": 1, "max": 6, "values": [1, 2, 3, 1, 1, 1, 5, 5, 1, 3] },
    { "seed": 42, "min": -5, "max": 5, "values": [2, -4, 0, 1, 0, 5, 0, 4, 4, 0] },
    {
      "seed": 42,
      "min": -2147483648,
      "max": 2147483647,
      "values": [689839276, -1602537751, -1667727366, 1352654494]
    }
  ],
  "chance": {
    "seed": 42,
    "p": 0.25,
    "values": [false, true, true, false, true, true, true, false]
  },
  "weightedIndex": {
    "seed": 42,
    "weights": [1, 0, 3, 6],
    "values": [3, 2, 2, 3, 0, 0, 0, 2, 3, 2]
  },
  "shuffle": {
    "seed": 42,
    "input": [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    "output": [3, 6, 8, 7, 5, 0, 9, 2, 1, 4]
  },
  "pick": {
    "seed": 42,
    "items": ["a", "b", "c", "d", "e"],
    "values": ["e", "c", "c", "c", "a", "a"]
  },
  "derive": {
    "seed": 42,
    "advanceParentBy": 3,
    "parts": ["trees"],
    "derivedSeed": 603386372,
    "nextUint32": [437433723, 1029619744, 1461879537]
  },
  "deriveSeed": [
    { "seed": 1, "parts": [], "result": 1364076727 },
    { "seed": 1, "parts": ["game"], "result": 124009399 },
    { "seed": 1, "parts": ["system", "hello.move"], "result": 204498773 },
    { "seed": 1, "parts": ["level", "hello"], "result": 272790550 },
    { "seed": 42, "parts": ["trees"], "result": 603386372 },
    { "seed": 42, "parts": [3, -7, "trees"], "result": 2727570057 },
    { "seed": 42, "parts": [-7, 3, "trees"], "result": 4078018444 },
    { "seed": 42, "parts": [1], "result": 1632292080 },
    { "seed": 42, "parts": ["1"], "result": 4047216699 },
    { "seed": 4294967295, "parts": ["ab", "c"], "result": 4019977712 },
    { "seed": 4294967295, "parts": ["a", "bc"], "result": 311128438 },
    { "seed": 7, "parts": ["grüße"], "result": 657519816 },
    { "seed": 7, "parts": ["🧸"], "result": 4128747485 },
    { "seed": 1, "parts": [1099511627781], "result": 3494922671 },
    { "seed": 1, "parts": [-1], "result": 1004207132 },
    { "seed": 1, "parts": [4294967295], "result": 3789879385 },
    { "seed": 1, "parts": [9007199254740991], "result": 435004988 },
    { "seed": 1, "parts": [-9007199254740991], "result": 3935751410 }
  ],
  "deriveSeedNested": {
    "expression": "deriveSeed(deriveSeed(42, \"chunk\", 3, -7), \"trees\")",
    "result": 3440708896
  },
  "encodedParts": {
    "parts": [3, -7, "trees"],
    "bytesHex": "01000000030000000000000001000000f9ffffffffffffff02000000050000007472656573000000"
  },
  "errors": [
    { "seed": 1, "parts": [1.5], "code": "TAE1301" },
    { "seed": 1, "parts": [{ "utf16": [55296] }], "code": "TAE1302" }
  ]
}
```

The `🧸` string is U+1F9F8 (UTF-8 `F0 9F A7 B8`). A lone surrogate does not survive every JSON
reader (System.Text.Json rejects one), so the error case gives the string as UTF-16 code units:
`{ "utf16": [55296] }` is U+D800. Tests build it with `String.fromCharCode(...units)` in TS and
`new string(units.Select(u => (char)u).ToArray())` in C#.

> **Implementation note (stream C).** The public API is exactly §9.2/§9.3. Small additions and
> clarifications:
>
> - `murmur3.ts` also exports `rotl32`, `murmur3MixBlock` and `murmur3Finish`, and `derive_seed.ts`
>   exports `encodeSeedParts` (the buffer-building reference encoding, used by tests to cross-check
>   the streamed hash). None of them is re-exported by `mod.ts`. The production `deriveSeed` streams
>   words and hand-encoded UTF-8 into the hash through one reused module-level stream, so its only
>   allocation is the rest array. The reference's fall-through `switch` in `murmur3` is written as
>   `if`s, because the root `compilerOptions` enable `noFallthroughCasesInSwitch` (same results).
> - `SeededRandom.setState`/`fromState` (TS) and `FromState` (C#) reject an all-zero state with
>   `TAE1303`: it is xoshiro's one fixed point and would return 0 forever. `fromState` keeps
>   `seed === 0`; `setState` keeps the current `seed`.
> - `weightedIndex`/`WeightedIndex` also throws `TAE1303` for `NaN` or infinite weights and for a
>   sum that overflows to infinity (the contract names negative and no positive weights).
> - The `TAE1301` error vector (`1.5`) cannot be expressed as a C# `SeedPart`: the type system
>   rejects it. `SeedDerivationTests` asserts that the JSON value is not an `Int64` and covers the
>   runtime `TAE1301` path with `long` values outside ±(2^53 − 1).
> - C#: `ToyArtErrorCodes.InvalidRandomArguments = "TAE1303"` was added (thrown by `Int`, `Pick`,
>   `WeightedIndex` and `FromState`). `Int` keeps its contract name with a `CA1720` suppression.
>   The TAE13xx factories live in the internal `Generation/GenerationErrors.cs` and mirror the TS
>   catalog texts. The tests read the linked vector file with `JsonDocument` (no reflection).

---

## 10. Errors, error codes and logging (DEV-11, DEV-12)

### 10.1 `ToyArtError`

```ts
// src/errors/toyart_error.ts
export type ErrorCode = `TAE${number}`;
/** One validation problem. Validation always collects all of them. */
export interface ValidationProblem {
  /** "entities[3].mesh.size.x" */
  readonly path: string;
  /** Includes a did-you-mean hint where one exists. */
  readonly message: string;
  readonly expected?: string;
  readonly received?: string;
}
/**
 * Every engine error. message =
 *   "<code> <title>: <what>\nWhy: <why>\nFix: <fix>\nDocs: <docs>"  (+ "\nProblems:\n- <path>: <message>" lines)
 */
export class ToyArtError extends Error {
  readonly code: ErrorCode;
  readonly title: string;
  readonly what: string;
  readonly why: string;
  readonly fix: string;
  /** "docs/errors.md#tae1001" */
  readonly docs: string;
  /** JSON-serializable parameters (automation, logs). */
  readonly details: Readonly<Record<string, unknown>>;
  readonly problems: readonly ValidationProblem[];
}
/** Type guard, optionally for one code. */
export function isToyArtError(error: unknown, code?: ErrorCode): error is ToyArtError;

// src/errors/define_errors.ts
export interface ErrorTemplate<P> {
  readonly code: ErrorCode;
  readonly title: string;
  /** "error" (thrown) or "warn" (logged with the code). */
  readonly level: "error" | "warn";
  what(params: P): string;
  why(params: P): string;
  fix(params: P): string;
}
/** A package's catalog; each entry becomes a typed factory: `throw coreErrors.unknownComponent({ name, site, candidates })`. */
export function defineErrors<const T extends Record<string, ErrorTemplate<never>>>(
  templates: T,
): {
  readonly [K in keyof T]: (
    params: Parameters<T[K]["what"]>[0],
    problems?: readonly ValidationProblem[],
  ) => ToyArtError;
};
/** Closest names by edit distance (<= 2), at most 3. */
export function didYouMean(name: string, candidates: readonly string[]): string[];
```

Example (asserted character for character by `core/src/errors/toyart_error_test.ts`, which
registers a `mover` Component and spawns `movr`):

```text
TAE1001 Unknown Component: "movr" in world.spawn().
Why: No Component named "movr" is registered in this Game. Did you mean "mover"?
Fix: Register its definition in a Plugin's `components` (definePlugin({ name, components: [Movr] })) and pass the Plugin to createGame({ plugins }), or fix the name.
Docs: docs/errors.md#tae1001
```

The definition name in the fix is the Component name in PascalCase, the convention every example in
this document follows.

### 10.2 Code scheme

`TAE` plus 4 digits. The **first digit is the owning package**; the second digit is the area. Codes
are stable forever: they are never reused or renumbered, and a retired code stays in its catalog
marked `retired`. C# uses the same space. Docs: `docs/errors.md`, one `## TAE1001 Unknown Component`
heading per code. `packages/engine/src/errors_catalog_test.ts` imports every catalog and asserts
that codes are unique, that each code is inside its package's range, and that every code has a
heading (and every heading a code).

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

### 10.3 M01 catalog

| Code    | Name                     | Level | Raised by                                                                  |
| ------- | ------------------------ | ----- | -------------------------------------------------------------------------- |
| TAE1001 | unknownComponent         | error | spawn, add, ensure, remove, has, query, automation, Level data             |
| TAE1002 | entityNotAlive           | error | add/remove on a despawned Entity                                           |
| TAE1003 | invalidComponentData     | error | spawn/add/emit/automation set/Level load validation (all problems)         |
| TAE1004 | invalidName              | error | names of Components, Resources, Events, Plugins, System keys, labels; `id` |
| TAE1005 | invalidFieldDefinition   | error | `field.*` options, defaults outside ranges                                 |
| TAE1006 | parentCycle              | error | core.hierarchy                                                             |
| TAE1007 | flushRunaway             | error | more than 16 hook rounds                                                   |
| TAE1008 | querySingleAmbiguous     | error | `query.single()` with several members                                      |
| TAE1101 | systemOrderCycle         | error | schedule resolution                                                        |
| TAE1102 | unknownOrderReference    | error | `after`/`before` (did-you-mean)                                            |
| TAE1103 | crossPhaseOrder          | error | `after`/`before` naming a System in another phase                          |
| TAE1104 | invalidStepCount         | error | `step(ticks)` not a non-negative safe integer                              |
| TAE1105 | catchUpLimitReached      | warn  | frame loop dropped Ticks (rate-limited)                                    |
| TAE1106 | timeScaleOutOfRange      | error | `setScale` outside 0..4 or NaN                                             |
| TAE1107 | systemFailed             | error | wraps an error thrown by a System (system, phase, tick, cause)             |
| TAE1108 | undeclaredEventRead      | error | `ctx.events.read` of a name not in `reads`                                 |
| TAE1109 | eventBacklogOverflow     | warn  | more than `maxEventBacklog` unread events of one type                      |
| TAE1110 | calledInsidePhase        | error | `step`, `advance`, `loadLevel` or `world.flush` called from inside a phase |
| TAE1111 | simulationDisposed       | error | any Simulation method after `dispose()`                                    |
| TAE1112 | invalidSimulationOptions | error | `createSimulation` options out of range (all problems)                     |
| TAE1113 | unknownSystem            | error | `setSystemEnabled` with an unknown full name (did-you-mean)                |
| TAE1201 | duplicateName            | error | registry (names both Plugins)                                              |
| TAE1202 | unknownResource          | error | `world.resource` (did-you-mean)                                            |
| TAE1203 | registryFrozen           | error | registration after `createSimulation` returned                             |
| TAE1204 | unknownEvent             | error | `emit`, `reads`, `reader` (did-you-mean)                                   |
| TAE1301 | invalidSeedPart          | error | `deriveSeed` number part not a safe integer (TS and C#)                    |
| TAE1302 | invalidSeedString        | error | `deriveSeed` string with a lone surrogate (TS and C#)                      |
| TAE1303 | invalidRandomArguments   | error | `int` bounds, `pick` on empty, bad weights                                 |
| TAE1304 | debugDrawOverflow        | warn  | more debug shapes than the buffers hold                                    |
| TAE2001 | noRendererBackend        | error | neither WebGPU nor WebGL2 (or forced backend unavailable)                  |
| TAE2002 | rendererUnavailable      | error | capture headless or before `start()` finished                              |
| TAE2003 | multipleActiveCameras    | warn  | more than one active `camera`                                              |
| TAE2004 | noActiveCamera           | warn  | no active `camera` while rendering (default pose at the origin)            |
| TAE2005 | captureFailed            | error | readback or encode failure                                                 |
| TAE3001 | unknownInputName         | error | Action/Axis name with no options entry (automation, injection)             |
| TAE3002 | unknownBinding           | error | Binding string not in the union                                            |
| TAE3003 | bindingDimensionMismatch | error | button binding on an Axis, 1D on a 2D Axis, and so on                      |
| TAE3004 | invalidAxisValue         | error | injected value of the wrong shape or non-finite                            |
| TAE3005 | invalidInputOption       | error | malformed `InputOptions`, `InjectOptions.ticks` not a non-negative integer |
| TAE4001 | invalidStylePreset       | error | `validateStylePreset` (all problems)                                       |
| TAE4002 | unknownPaletteSlot       | error | `resolveColor` (render logs it as warn and uses magenta)                   |
| TAE4003 | unknownStylePreset       | error | unknown preset id                                                          |
| TAE4004 | unsupportedStyleOverride | error | palette id string in an override (supported from STY-04)                   |
| TAE5001 | tweenPathInvalid         | error | path unknown or not numeric (quaternion fields included)                   |
| TAE5002 | tweenTargetMissing       | warn  | target Component missing when the tween advances                           |
| TAE5003 | invalidTweenOptions      | error | both/neither `to`/`by`, negative duration, repeat < -1                     |
| TAE9001 | containerNotFound        | error | `createGame`/`start` container                                             |
| TAE9002 | editorDisabled           | error | `openEditor()` with `editor: false`                                        |
| TAE9003 | gameStopped              | error | any Game method after `stop()`                                             |
| TAE9004 | invalidUrlOption         | warn  | unparsable `?renderer`, `?seed`, `?log`, `?debug`, `?automation`           |
| TAE9005 | unknownEntity            | error | automation call with an id that is not alive                               |
| TAE9006 | gameAlreadyStarted       | error | a second `start()`                                                         |

C# (`ToyArtEngine.Server.Diagnostics`):

```cs
public sealed class ToyArtException(string code, string title, string what, string why, string fix) : Exception
{
    public string Code { get; } public string Title { get; } public string What { get; }
    public string Why { get; } public string Fix { get; } public string Docs { get; } // "docs/errors.md#tae1301"
}
public static class ToyArtErrorCodes { public const string InvalidSeedPart = "TAE1301"; public const string InvalidSeedString = "TAE1302"; }
```

### 10.4 Logger (TS) and categories (C#)

```ts
// src/log/logger.ts
export type LogLevel = "debug" | "info" | "warn" | "error" | "off";
export interface LogRecord {
  readonly time: number; // performance.now() or Date.now() in tools
  readonly level: Exclude<LogLevel, "off">;
  readonly category: string;
  readonly message: string;
  readonly code?: ErrorCode;
  readonly data?: unknown;
}
/** Category logger. Pass data as the 2nd argument instead of building strings, so disabled levels cost nothing. */
export interface Logger {
  readonly category: string;
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  /** A ToyArtError logs its full message with its code. */
  warn(message: string | ToyArtError, data?: unknown): void;
  error(message: string | ToyArtError, data?: unknown): void;
  /** Guard for expensive messages in hot paths. */
  enabled(level: Exclude<LogLevel, "off">): boolean;
}
/** Cached per category. Engine categories: "core", "events", "render", "input", "style", "animation", "engine", "game", "level"; Plugins use their name. */
export function getLogger(category: string): Logger;
/** Exact category or "*". Default "info". */
export function setLogLevel(category: string, level: LogLevel): void;
/** Receive every record at or above its category level (console sink is installed by default). */
export function addLogSink(sink: (record: LogRecord) => void): () => void;
/** Tests: collect records until disposed. */
export function captureLogs(): { readonly records: readonly LogRecord[]; dispose(): void };
```

The logger state is process-wide. That is acceptable, because levels are configuration and tests
use `captureLogs`. DEV-11's `log.physics.warn(...)` form is written `getLogger("physics").warn(...)`.
C#: `ToyArtLogCategories` holds constants for `ILogger` categories that mirror TS categories
one-to-one with a prefix (`"render"` ↔ `"ToyArtEngine.Render"`, `"net"` ↔ `"ToyArtEngine.Net"`,
`"generation"` ↔ `"ToyArtEngine.Generation"`). `appsettings.json` filters read the same as `?log=`.

> **Implementation note (stream C).** `ToyArtLogCategories` holds `Prefix` (`"ToyArtEngine."`), one
> constant per engine category (`Core`, `Events`, `Render`, `Input`, `Style`, `Animation`, `Engine`,
> `Game`, `Level`, `Net`, `Generation`), `All` (TS category → `ILogger` category) and
> `ForCategory(tsCategory)`, which applies the rule (prefix plus the name with an upper-case first
> letter) to Plugin categories too. `ToyArtException` additionally exposes
> `static DocsLinkFor(code)`. Their tests live in
> `server/tests/ToyArtEngine.Server.Tests/Diagnostics/` (`ToyArtLogCategoriesTests`,
> `ToyArtExceptionTests`, which asserts the shared message layout).

---

## 11. Cross-package seams

| Provider  | Exposes                                                                                                                                     | Used by                                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| core      | type maps, `field.*`, `define*`, World, Query, Simulation, phases, time, events, registry view, math, random, errors, logger, DebugDraw     | every package                                                                   |
| core      | Resources `time`, `floatingOrigin`, `debugDraw`; Components `transform`, `parent`, `name`, `hidden`; System `core.hierarchy`                | render (all), animation (`time` via ctx), engine (automation)                   |
| style     | Resource `style` (`StyleState`), `StylePreset` types, `MATERIAL_FAMILIES`, `resolveColor`                                                   | render (materials, lights, camera), engine (options)                            |
| input     | Resource `input` (`Input`), `getGameInput` (`GameInput`), `attachDevices`, Systems `input.poll`/`input.latch`                               | gameplay Systems (`world.resource("input")`), engine (`game.input`, automation) |
| animation | Component `tweens`, event `tweenFinished`, `tween()`, System `animation.tweens`                                                             | gameplay, sandbox, M02 PHY-13                                                   |
| render    | Components `mesh`, `camera`, `light`; `RenderPlugin` (`renderer`, `start`, `stop`); `Renderer`; `encodePng`; `renderErrors`; render Systems | engine (`game.renderer`, overlay stats, automation capture and its TAE2002)     |
| engine    | `createGame`, `defineLevel`, automation, overlay, URL options                                                                               | Game code, Playwright, AI agents                                                |

> **Implementation note (review fixes).** Error catalogs follow one rule: every package's `mod.ts`
> exports its own catalog as `<package>Errors` (`coreErrors`, `styleErrors`, `inputErrors`,
> `animationErrors`, `renderErrors`), so a sibling package raises another package's error through
> its public API and never by relative path into its `src/`. `@toyart/engine` re-exports only
> `coreErrors` (Game catalogs build on `defineErrors`); Game code matches errors by code with
> `isToyArtError(error, "TAE2002")`.

What render reads, precisely:

- `transform.position|rotation|scale`, `mesh.*` (all fields), `camera.*`, `light.*`, presence of
  `hidden`, and `name.value` (debug labels only);
- Resources `time.alpha`, `time.realDelta`, `style.preset`/`style.version`,
  `floatingOrigin.position`/`version`, and `debugDraw` buffers.

Render registers no Resources. Animation addresses fields only through `NumericPath` strings
compiled against `registry.component(name).fields`, so any registered Game Component works with no
animation code.

---

## 12. Usage examples

### 12.1 Defining and registering a Component with a schema

```ts
// apps/sandbox/src/components.ts
import { type ComponentData, defineComponent, field } from "@toyart/engine";

/** Drives an Entity on the ground plane with the `move` Axis. */
export const Mover = defineComponent("mover", {
  doc: "Moves the Entity on the ground plane with the `move` Axis.",
  fields: {
    speed: field.number({ default: 4, min: 0, max: 20, unit: "m/s", doc: "Top speed." }),
    turnRate: field.number({
      default: 12,
      min: 0,
      unit: "1/s",
      doc: "How fast it turns to face the move direction.",
    }),
  },
});

/** Tag: the Entity the local Player controls. */
export const Player = defineComponent("player", {
  doc: "Marks the Entity the local Player controls.",
  fields: {},
});

/** A toy on the board that squashes when the Player bumps it. */
export const Prop = defineComponent("prop", {
  doc: "A toy on the board that reacts when the Player bumps it.",
  fields: { touching: field.boolean({ doc: "True while the Player is within bump range." }) },
});

declare module "@toyart/engine" {
  interface ComponentTypes {
    mover: ComponentData<typeof Mover>; // { speed: number; turnRate: number }
    player: ComponentData<typeof Player>; // {}
    prop: ComponentData<typeof Prop>; // { touching: boolean }
  }
}
```

```ts
// apps/sandbox/src/events.ts
import { defineEvent, type EventData, field } from "@toyart/engine";

export const PropBumped = defineEvent("propBumped", {
  doc: "The Player started touching a prop.",
  fields: { prop: field.entity(), speed: field.number({ unit: "m/s" }) },
});

declare module "@toyart/engine" {
  interface EventTypes {
    propBumped: EventData<typeof PropBumped>;
  }
}
```

Registration happens in the Plugin (§12.3): `components: [Mover, Player, Prop]`, `events: [PropBumped]`.

### 12.2 Systems

```ts
// apps/sandbox/src/systems.ts
import { clamp, defineSystem, quat, tween, wrapAngle } from "@toyart/engine";

const BOARD_HALF_X = 9.5;
const BOARD_HALF_Z = 6.5;

/** Moves and turns every Mover from the `move` Axis (up / W = away from the camera = -Z). */
export const move = defineSystem({
  doc: "Moves and turns every Mover from the move Axis.",
  queries: { movers: { with: ["transform", "mover"] } },
  run(world, { queries, dt }) {
    const dir = world.resource("input").axis("move"); // Readonly<Vec2>, reused: no allocation
    if (dir.x === 0 && dir.y === 0) return;
    const targetYaw = Math.atan2(-dir.x, dir.y); // yaw 0 faces -Z
    for (const e of queries.movers) {
      const p = e.transform.position;
      p.x = clamp(p.x + dir.x * e.mover.speed * dt, -BOARD_HALF_X, BOARD_HALF_X);
      p.z = clamp(p.z - dir.y * e.mover.speed * dt, -BOARD_HALF_Z, BOARD_HALF_Z);
      const yaw = quat.yawOf(e.transform.rotation);
      const turn = Math.min(1, e.mover.turnRate * dt);
      quat.fromYaw(e.transform.rotation, yaw + wrapAngle(targetYaw - yaw) * turn);
    }
  },
});

/** Emits propBumped when the Player starts touching a prop. */
export const bump = defineSystem({
  after: ["move"],
  queries: {
    players: { with: ["transform", "player"] },
    props: { with: ["transform", "prop"] },
  },
  run(_world, { queries, events }) {
    const player = queries.players.single();
    if (!player) return;
    const speed = player.mover?.speed ?? 0; // `mover` is optional on this query's Entities
    const props = queries.props.entities; // index loop: allocation-free
    for (let i = 0; i < props.length; i++) {
      const prop = props[i];
      const dx = prop.transform.position.x - player.transform.position.x;
      const dz = prop.transform.position.z - player.transform.position.z;
      const near = dx * dx + dz * dz < 1.2 * 1.2;
      if (near && !prop.prop.touching) events.emit("propBumped", { prop: prop.id, speed });
      prop.prop.touching = near;
    }
  },
});

/** Squashes bumped props (reads events, starts tweens). */
export const squashOnBump = defineSystem({
  phase: "postTick",
  reads: ["propBumped"],
  before: ["animation.tweens"],
  run(world, { events }) {
    for (const bumped of events.read("propBumped")) {
      const prop = bumped.prop === null ? undefined : world.get(bumped.prop);
      if (prop) {
        tween(world, prop, "mesh.offset.scale.y", {
          from: 0.7,
          to: 1,
          duration: 0.35,
          ease: "easeOutBack",
        });
      }
    }
  },
});

/** A small hop on `jump` (visual only in M01; the Character Controller arrives in M02). */
export const hop = defineSystem({
  queries: { players: { with: ["player", "mesh"] } },
  run(world, { queries }) {
    if (!world.resource("input").pressed("jump")) return;
    for (const toy of queries.players) {
      tween(world, toy, "mesh.offset.position.y", {
        to: 0.6,
        duration: 0.18,
        ease: "easeOutQuad",
        yoyo: true,
        repeat: 1,
        tag: "hop",
      });
    }
  },
});
```

### 12.3 A query with add/remove hooks (and the Plugin)

```ts
// apps/sandbox/src/hello_plugin.ts
import { definePlugin, defineResource, type ResourceData } from "@toyart/engine";
import { Mover, Player, Prop } from "./components.ts";
import { PropBumped } from "./events.ts";
import { bump, hop, move, squashOnBump } from "./systems.ts";

/** Resource "board": live counts for the HUD and for tests. */
export const Board = defineResource("board", {
  doc: "Live statistics about the board.",
  create: () => ({ props: 0 }),
});
declare module "@toyart/engine" {
  interface ResourceTypes {
    board: ResourceData<typeof Board>;
  }
}

export const hello = definePlugin({
  name: "hello",
  doc: "M01 vertical slice: drive a toy around a table-top board.",
  components: [Mover, Player, Prop],
  resources: [Board],
  events: [PropBumped],
  systems: { move, bump, squashOnBump, hop },
  setup(world, { log }) {
    const board = world.resource("board");
    const props = world.query({ with: ["transform", "prop"], without: ["hidden"] });
    // Also called right away for props that already exist.
    const offAdded = props.onEntityAdded((prop) => {
      board.props++;
      log.debug("prop added", { id: prop.id, at: prop.transform.position });
    });
    // Data is still readable here, even on despawn.
    const offRemoved = props.onEntityRemoved((prop) => {
      board.props--;
      log.debug("prop removed", { id: prop.id });
    });
    return () => {
      offAdded();
      offRemoved();
    };
  },
});
```

### 12.4 The sandbox "hello" Level

```ts
// apps/sandbox/src/hello_level.ts
import { defineLevel, tween } from "@toyart/engine";

/** Level "hello": one 20 m × 14 m Diorama board, five props, a lamp, the toy and the camera. */
export const helloLevel = defineLevel({
  name: "hello",
  doc: "A felt board with five toy props and one controllable toy under the three-quarter camera.",
  entities: [
    {
      name: { value: "ground" },
      transform: { position: { y: -0.3 } },
      mesh: {
        shape: "roundedBox",
        size: { x: 20, y: 0.6, z: 14 },
        cornerRadius: 0.25,
        color: "felt-grass",
        family: "felt",
        castShadow: false,
      },
    },
    {
      name: { value: "block" },
      prop: {},
      transform: { position: { x: -5, y: 0.5, z: -3 } },
      mesh: {
        shape: "roundedBox",
        size: { x: 1, y: 1, z: 1 },
        color: "light-wood",
        family: "wood",
      },
    },
    {
      name: { value: "ball" },
      prop: {},
      transform: { position: { x: 4, y: 0.6, z: -4 } },
      mesh: {
        shape: "sphere",
        size: { x: 1.2, y: 1.2, z: 1.2 },
        color: "sky-blue",
        family: "glossyPlastic",
      },
    },
    {
      name: { value: "drum" },
      prop: {},
      transform: { position: { x: 6, y: 0.75, z: 3 } },
      mesh: {
        shape: "cylinder",
        size: { x: 1, y: 1.5, z: 1 },
        color: "sunflower",
        family: "vinyl",
      },
    },
    {
      name: { value: "cone" },
      prop: {},
      transform: { position: { x: -6, y: 0.6, z: 4 } },
      mesh: { shape: "cone", size: { x: 1.2, y: 1.2, z: 1.2 }, color: "lavender", family: "clay" },
    },
    {
      name: { value: "ring" },
      prop: {},
      transform: { position: { x: 0, y: 0.2, z: -5 } },
      mesh: {
        shape: "torus",
        size: { x: 1.4, y: 0.4, z: 1.4 },
        color: "bubblegum",
        family: "vinyl",
      },
    },
    {
      name: { value: "lamp" },
      transform: { position: { x: 6, y: 2, z: 3 } },
      light: { kind: "point", intensity: 2, range: 5 },
    },
  ],
  setup(world, { random }) {
    // Idle bob on the visual offset only, phase-shifted per prop with the Level's seeded stream.
    // (Adding `tweens` does not change this query's membership, so iterating it here is safe.)
    for (const prop of world.query({ with: ["prop", "mesh"] }).entities) {
      tween(world, prop, "mesh.offset.position.y", {
        to: 0.15,
        duration: 0.9,
        delay: random.range(0, 0.9),
        repeat: -1,
        yoyo: true,
      });
    }
    const ring = world.findByName("ring");
    if (ring) {
      tween(world, ring, "mesh.offset.rotationDeg.y", {
        by: 360,
        duration: 6,
        ease: "linear",
        repeat: -1,
      });
    }

    // The controllable toy (hero colors are reserved for the Player).
    const toy = world.spawn({
      name: { value: "toy" },
      player: {},
      transform: { position: { x: 0, y: 0.45, z: 0 } },
      mesh: {
        shape: "capsule",
        size: { x: 0.7, y: 0.9, z: 0.7 },
        color: "hero-primary",
        family: "vinyl",
      },
      mover: { speed: 4 },
    });
    tween(world, toy, "mesh.offset.scale.y", {
      to: 1.04,
      duration: 0.8,
      repeat: -1,
      yoyo: true,
      tag: "breathe",
    });

    // Camera: pitch 52°, FOV 22°, distance 28 m and the soft follow spring come from the Diorama preset.
    world.spawn({ name: { value: "camera" }, camera: { follow: toy.id } });
  },
});
```

```ts
// apps/sandbox/main.ts
import { createGame } from "@toyart/engine";
import { hello } from "./src/hello_plugin.ts";
import { helloLevel } from "./src/hello_level.ts";

const game = createGame({
  container: "#game",
  perspective: "topDown",
  style: "diorama",
  plugins: [hello],
  level: helloLevel,
});
await game.start();
// Console: __toyart.pause(); __toyart.step(1); game.time.setScale(0.5); F3 toggles the overlay.
Object.assign(globalThis, { game }); // sandbox only: console access
```

### 12.5 Headless `deno test` stepping 60 Ticks

```ts
// apps/sandbox/src/hello_level_test.ts
import { assert, assertAlmostEquals, assertEquals, assertThrows } from "@std/assert";
import { createGame, isToyArtError, ToyArtError } from "@toyart/engine";
import { hello } from "./hello_plugin.ts";
import { helloLevel } from "./hello_level.ts";

Deno.test("holding the move Axis right for 60 Ticks moves the toy 4 m", async () => {
  const game = createGame({ headless: true, plugins: [hello], level: helloLevel });
  await game.start();
  const toy = game.world.query({ with: ["player", "transform"] }).single();
  assert(toy, "the hello Level spawns exactly one Player toy");
  const startX = toy.transform.position.x;

  game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
  game.step(60);

  assertEquals(game.time.tick, 60);
  assertAlmostEquals(toy.transform.position.x - startX, 4, 1e-9); // 4 m/s × 60 × (1/60) s
  assertEquals(game.world.resource("board").props, 5);
});

Deno.test("spawning an unregistered Component throws TAE1001 with a fix hint", () => {
  const game = createGame({ headless: true }); // the hello Plugin is not registered
  const error = assertThrows(() => game.world.spawn({ mover: { speed: 1 } }), ToyArtError);
  assert(isToyArtError(error, "TAE1001"));
  assert(error.fix.includes("components"));
});

Deno.test("the same Seed gives bit-identical state", async () => {
  const run = async () => {
    const game = createGame({ headless: true, plugins: [hello], level: helloLevel, seed: 99 });
    await game.start();
    game.input.setAxis("move", { x: 0.6, y: 0.8 }, { ticks: 90 });
    game.step(120);
    return game.automation.find({ with: ["mesh"] }).map((id) => game.automation.entity(id));
  };
  assertEquals(await run(), await run());
});
```

### 12.6 Playwright through `window.__toyart`

```ts
// apps/sandbox/e2e/hello.e2e.ts   (deno task e2e; not matched by `deno test` globs)
import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { chromium } from "playwright"; // exact npm version pinned in the root import map
import type { BrowserGame } from "@toyart/engine"; // also brings the Window.__toyart declaration

const baseUrl = Deno.env.get("TOYART_E2E_URL") ?? "http://localhost:4173";

Deno.test("the move Axis drives the toy for 60 Ticks and capture is non-blank (WebGL2)", async () => {
  const browser = await chromium.launch({
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    const consoleErrors: string[] = [];
    page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
    await page.goto(`${baseUrl}/?renderer=webgl2&automation=1&debug=1&seed=1`);
    await page.waitForFunction(() => window.__toyart?.state().ready === true);

    const result = await page.evaluate(async () => {
      const t = window.__toyart!;
      t.pause();
      const [toy] = t.find({ name: "toy" });
      const before = t.get(toy, "transform") as { position: { x: number } };
      t.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
      const state = t.step(60);
      const after = t.get(toy, "transform") as { position: { x: number } };
      const shot = await t.capture({ width: 640, height: 360 });
      // The exit criterion names game.renderer.capture(); the sandbox exposes `game` on globalThis.
      const game = (globalThis as unknown as { game: BrowserGame }).game;
      const blob = await game.renderer.capture({ width: 640, height: 360 });
      return {
        before,
        after,
        state,
        stats: shot.stats,
        png: shot.dataUrl.slice(0, 22),
        blob: { type: blob.type, size: blob.size },
        errors: t.errors(),
      };
    });

    assertAlmostEquals(result.after.position.x - result.before.position.x, 4, 1e-6);
    assertEquals(result.state.backend, "webgl2");
    assertEquals(result.png, "data:image/png;base64,");
    assertEquals(result.blob.type, "image/png");
    assert(result.blob.size > 1000, `tiny PNG: ${result.blob.size} bytes`);
    assert(
      result.stats.distinctColors > 16 && result.stats.lumaStdDev > 2,
      `blank capture: ${JSON.stringify(result.stats)}`,
    );
    assertEquals(result.errors.filter((e) => e.level === "error"), []);
    const overlayBackend = await page.textContent("[data-toyart-overlay-backend]");
    assert(overlayBackend?.includes("WebGL2"));
    assertEquals(consoleErrors, []);
  } finally {
    await browser.close();
  }
});
```

---

> **Implementation note (review fixes).** The shipped sandbox differs from §12.2 to §12.4 in small
> ways: `hop` calls `cancelTweens(world, toy, { tag: "hop" })` and passes `from: 0`, so jumping
> again mid-hop restarts the hop instead of leaving the toy floating (the later tween on a path wins);
> `bump` queries `mover` and reports the driven speed (move Axis length × top speed); the board size
> lives in `src/board.ts`, shared by the Level and the movement bounds; Level setup iterates a copy
> of the query's entities; and the plugin logs copied numbers, not live Component objects.

## 13. The sandbox "hello" Level

| Entity | Components                                     | Notes                                                                          |
| ------ | ---------------------------------------------- | ------------------------------------------------------------------------------ |
| ground | name, transform, mesh                          | roundedBox 20 × 0.6 × 14 m, top at y = 0, `felt-grass`, `felt`, no cast shadow |
| block  | name, prop, transform, mesh (+tweens)          | roundedBox 1 m, `light-wood`, `wood`; idle bob                                 |
| ball   | name, prop, transform, mesh (+tweens)          | sphere 1.2 m, `sky-blue`, `glossyPlastic`; idle bob                            |
| drum   | name, prop, transform, mesh (+tweens)          | cylinder 1 × 1.5 m, `sunflower`, `vinyl`; idle bob                             |
| cone   | name, prop, transform, mesh (+tweens)          | cone 1.2 m, `lavender`, `clay`; idle bob                                       |
| ring   | name, prop, transform, mesh (+tweens)          | torus 1.4 × 0.4 m, `bubblegum`, `vinyl`; idle bob and spin (6 s per turn)      |
| lamp   | name, transform, light                         | point light, intensity 2, range 5 m (exercises REN-10 local lights)            |
| toy    | name, player, transform, mesh, mover (+tweens) | capsule 0.7 × 0.9 m, `hero-primary`, `vinyl`, speed 4 m/s, breathing squash    |
| camera | name, camera                                   | follows the toy; everything else from `style.camera`                           |

Controls (all through Bindings, never raw devices):

| Input                                                     | Effect                                                                                 |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `move` Axis: WASD, arrows, left stick, D-pad, touch stick | Drive the toy (clamped to the board)                                                   |
| `jump` Action: Space, gamepad South, touch button A       | Visual hop (tween)                                                                     |
| touching a prop                                           | `propBumped` event, prop squashes                                                      |
| F3                                                        | Debug overlay (FPS, backend, Entities, draw calls)                                     |
| Browser console                                           | `__toyart.pause()`, `__toyart.step(1)`, `__toyart.resume()`, `game.time.setScale(0.5)` |
| `?renderer=webgl2`                                        | Same Level on WebGL2                                                                   |

Headless `printSystems()` for the sandbox (asserted in `hello_level_test.ts`):

```text
phase       #  system               plugin     after / before
input       1  input.poll           input
preTick     1  input.latch          input
tick        1  hello.move           hello
tick        2  hello.bump           hello      after hello.move
tick        3  hello.hop            hello
postTick    1  hello.squashOnBump   hello      before animation.tweens
postTick    2  animation.tweens     animation  after physicsWriteback, before core.hierarchy
postTick    3  core.hierarchy       core
```

The browser Game adds `render.snapshot` (postTick 4, after core.hierarchy); `render.style`,
`render.sync`, `render.camera`, `render.lights` and `render.cull` (preRender 1–5); `render.draw`
(render 1); and `engine.overlay` (postRender 1).

---

## 14. Tests, bench and Playwright plan

### 14.0 Feature IDs → API → tests

Every M01 feature row in [features.md](../features.md) and where it lands. Paths are relative to
`packages/` unless they start with `apps/` or `server/`.

| ID      | API (section)                                                                       | Test(s)                                                                                                                       |
| ------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| CORE-01 | `World.spawn/despawn/add/ensure/remove/has/get` (§3.3, §3.4)                        | `core/src/ecs/world_test.ts`, `world_types_test.ts`                                                                           |
| CORE-02 | `field.*`, `defineComponent`, `validateData`, `RegistryView.component` (§3.2, §3.8) | `core/src/ecs/schema_test.ts`, `schema_types_test.ts`, `field_values_test.ts`                                                 |
| CORE-03 | `world.query`, declared `queries`, `onEntityAdded/Removed` (§3.5)                   | `core/src/ecs/query_test.ts`, `query_alloc_test.ts`                                                                           |
| CORE-04 | `PHASES`, `defineSystem`, ordering, `describeSchedule` (§3.8)                       | `core/src/schedule/scheduler_test.ts`                                                                                         |
| CORE-05 | `Simulation.advance`, catch-up cap, `alpha` (§3.9)                                  | `core/src/loop/simulation_test.ts`                                                                                            |
| CORE-06 | `TimeControl`, `step`, `timer` (§3.9)                                               | `simulation_test.ts`, `core/src/loop/timer_test.ts`                                                                           |
| CORE-07 | `defineEvent`, `EventBus`, `SystemEvents` (§3.7)                                    | `core/src/events/event_bus_test.ts`                                                                                           |
| CORE-08 | `definePlugin`, `defineBehavior`, registry rules (§3.8)                             | `core/src/schedule/registry_test.ts`, `plugin_test.ts`                                                                        |
| CORE-09 | `vec2`, `vec3`, `quat`, scalar, spring, origin helpers (§3.12); no matrices (§17)   | `core/src/math/*_test.ts`                                                                                                     |
| CORE-10 | `deriveSeed`, `SeededRandom`, C# port (§9)                                          | `core/src/random/*_test.ts`, `server/tests/.../Generation/*Tests.cs`                                                          |
| CORE-11 | `defineResource`, `world.resource` (§3.6)                                           | `core/src/ecs/resource_test.ts`                                                                                               |
| CORE-13 | `transform`, `parent`, `core.hierarchy` (§3.10)                                     | `core/src/ecs/hierarchy_system_test.ts`                                                                                       |
| CORE-14 | the structural-change rule and flush (§3.4)                                         | `core/src/ecs/deferred_changes_test.ts`                                                                                       |
| CORE-15 | `createGame`, options, wiring (§8)                                                  | `engine/src/create_game_test.ts`                                                                                              |
| CORE-16 | `HeadlessGame` (§8.2, §8.3)                                                         | `create_game_test.ts`, `apps/sandbox/src/hello_level_test.ts`, `engine/src/layering_test.ts`                                  |
| REN-01  | `RenderPlugin.start`, `Renderer.backend`, `qualitySettings` (§7.2, §7.5)            | `render/src/quality_test.ts`; `hello.e2e.ts` (backend, overlay label)                                                         |
| REN-02  | render sync contract (§7.3, §7.4)                                                   | `render/src/backend/render_backend_test.ts` (real System bodies write no Component data); `hello.e2e.ts` (moved toy captured) |
| REN-04  | `camera` Component, `threeQuarterPose`, `CameraStyle` (§7.1, §7.2, §4)              | `render/src/camera/three_quarter_pose_test.ts`                                                                                |
| REN-08  | `toonParamsFromStyle`, `toonSurfaceFromStyle`, toon material (§7.2, §7.5)           | `render/src/materials/toon_params_test.ts`                                                                                    |
| REN-10  | `light` Component, `keyLightDirection`, `selectNearestLights` (§7.1, §7.2)          | `render/src/lighting/light_params_test.ts`                                                                                    |
| REN-20  | `mesh.layer`, `LAYER_CULL_DISTANCE`, `isLayerVisible` (§7.1, §7.2)                  | `render/src/culling/layer_culling_test.ts`                                                                                    |
| REN-26  | `DebugDraw`, Resource `debugDraw`, `ctx.debug` (§3.11)                              | `core/src/debug/debug_draw_test.ts` (lifetimes, overflow TAE1304, disabled = no-op)                                           |
| REN-27  | `Renderer.capture`, `capturePixels`, `encodePng` (§7.2)                             | `hello.e2e.ts`                                                                                                                |
| STY-01  | `StylePreset`, `stylePresetFields`, `validateStylePreset`, `resolveStyle` (§4)      | `style/src/style_preset_schema_test.ts`, `diorama_test.ts`, `resolve_style_test.ts`                                           |
| INP-01  | `KeyCode`, `Mouse.*` Bindings, keyboard/mouse adapters, `pointerLock` (§5)          | `input/src/devices/keyboard_test.ts`, `mouse_test.ts`                                                                         |
| INP-02  | `Gamepad.*` Bindings, `deadzone`, gamepad adapter (§5)                              | `input/src/devices/gamepad_test.ts`                                                                                           |
| INP-03  | `Touch.*` Bindings, touch adapter, `touchControls` (§5)                             | `input/src/devices/touch_test.ts`                                                                                             |
| INP-04  | `InputActions`, `InputAxes`, `Input`, `GameInput`, `InputOptions` (§5)              | `input/src/bindings_test.ts`, `input_state_test.ts`                                                                           |
| ANI-01  | `tween`, `tweenSequence`, `cancelTweens`, `ease`, `tweenFinished` (§6)              | `animation/src/easing_test.ts`, `tween_test.ts`, `tween_alloc_test.ts`                                                        |
| DEV-08  | `engine.overlay` (§8.4); graph, network stats, Chunk states deferred (§17)          | `hello.e2e.ts` (overlay backend label)                                                                                        |
| DEV-11  | `getLogger`, `setLogLevel`, `?log=`, C# `ToyArtLogCategories` (§10.4)               | `core/src/log/logger_test.ts`, `ToyArtLogCategoriesTests`                                                                     |
| DEV-12  | `ToyArtError`, `defineErrors`, catalogs, `docs/errors.md` (§10)                     | `core/src/errors/toyart_error_test.ts`, `engine/src/errors_catalog_test.ts`                                                   |
| DEV-17  | `ToyArtAutomation`, `window.__toyart` (§8.5)                                        | `engine/src/automation_test.ts`, `hello.e2e.ts`                                                                               |
| QA-03   | Playwright under Deno (§14.4)                                                       | `apps/sandbox/e2e/hello.e2e.ts`                                                                                               |
| PERF-05 | allocation-free hot paths (invariant 5)                                             | `query_bench.ts`, `*_alloc_test.ts` (§14.3)                                                                                   |

### 14.1 Exit criteria → tests

| M01 exit criterion                                                 | Test(s)                                                                                                                             |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| spawn/despawn                                                      | `core/src/ecs/world_test.ts`                                                                                                        |
| query add/remove hooks                                             | `core/src/ecs/query_test.ts` (timing inside/outside phases, `existing` replay, removed hook sees data)                              |
| structural changes during iteration                                | `core/src/ecs/deferred_changes_test.ts` (spawn/add/remove/despawn inside a System; `without` consistency; per-phase flush; TAE1007) |
| printed System order                                               | `core/src/schedule/scheduler_test.ts` (exact table), `apps/sandbox/src/hello_level_test.ts`                                         |
| max 5 catch-up ticks                                               | `core/src/loop/simulation_test.ts` (`advance(0.25)` → 5 run, 10 dropped, TAE1105 logged once)                                       |
| time scale 0 to 4                                                  | `simulation_test.ts` (0 → no Ticks; 4 → 4× Ticks; 4.01/-0.1/NaN → TAE1106; change applies next Frame)                               |
| pause and single-step                                              | `simulation_test.ts` (paused frames run 0 Ticks; `step(1)` runs input once, 1 Tick, frame phases once, alpha 1)                     |
| events read once per phase                                         | `core/src/events/event_bus_test.ts` (0-Tick Frames, 5-Tick Frames, paused, same-phase emit, cap TAE1109, TAE1108)                   |
| duplicate registry names rejected                                  | `core/src/schedule/registry_test.ts` (each kind, Plugin names, labels vs System short names, TAE1203 after freeze)                  |
| PRNG vectors in `deno test` and `dotnet test`                      | `core/src/random/*_test.ts`, `server/tests/.../Generation/*Tests.cs`                                                                |
| 10,000-Entity query: no heap growth over 1,000 iterations          | `core/src/ecs/query_bench.ts` (report), `core/src/ecs/query_alloc_test.ts` (gate)                                                   |
| Playwright: `move` Axis 60 Ticks, transform changed, non-blank PNG | `apps/sandbox/e2e/hello.e2e.ts` (`__toyart.capture` stats and `game.renderer.capture()` Blob)                                       |
| debug overlay shows backend; `?renderer=webgl2` works              | `hello.e2e.ts` (overlay `data-toyart-overlay-backend`)                                                                              |
| unregistered Component → TAE code + fix hint                       | `world_test.ts`, `hello_level_test.ts`                                                                                              |
| 60 fps on desktop Chromium (mid-range GPU)                         | manual check with the overlay; recorded in the M01 PR description                                                                   |

### 14.2 Other tests per package

- **core:**
  - `schema_test.ts`: defaults, every kind round-trips JSON, all problems collected, did-you-mean on
    unknown fields;
  - `schema_types_test.ts`: compile-time `@ts-expect-error` cases (typo key in spawn, wrong field
    type, readonly Component keys, raw number as EntityId, quaternion tween path, `alpha` in a Tick
    System, read of an undeclared event, unknown Resource);
  - `deferred_changes_test.ts` also covers `ensure`: two `tween()`-style appends to a pending
    Component in one phase both survive the flush;
  - `hierarchy_system_test.ts`, `timer_test.ts`, `math/*_test.ts`, `logger_test.ts`,
    `determinism_test.ts`, `resource_test.ts`, `plugin_test.ts` (setup order, disposers in reverse);
  - `debug/debug_draw_test.ts`: Tick vs Frame lifetimes, overflow logs TAE1304 once per Frame,
    disabled draw records nothing;
  - `errors/toyart_error_test.ts`: message format (§10.1, character for character), `problems`
    lines, `isToyArtError` with and without a code, `didYouMean`.
- **style:**
  - `diorama_test.ts`: validates, and the values match the §4 table;
  - `style_preset_schema_test.ts`: schema type equals `StylePreset`;
  - `resolve_style_test.ts`, `resolve_color_test.ts`.
- **input:**
  - `bindings_test.ts`: dimension rules, TAE3002/3003;
  - `input_state_test.ts`: Tick latching of taps between Ticks, Frame vs Tick edges, injection Tick
    counts, largest-magnitude combine, deadzone;
  - device adapters tested with fake event targets.
- **animation:** `easing_test.ts` (endpoints 0→0, 1→1); `tween_test.ts` (60-Tick progression, delay,
  `by`, yoyo, repeat, `-1`, finished event, cancel, TAE5001/5003, missing target TAE5002, ordering
  before `core.hierarchy`).
- **render (headless-safe parts):** `toon_params_test.ts` (soft vs toon, band padding),
  `three_quarter_pose_test.ts` (Diorama pose numbers), `light_params_test.ts` (Diorama key
  direction at camera yaw 0 and 90, nearest-N selection and ties), `layer_culling_test.ts`,
  `quality_test.ts`, `components_test.ts`, `render_systems_test.ts` (browser mode registers exactly
  the §7.3 Systems with their phases and order; headless mode registers none).
- **engine:**
  - `create_game_test.ts`: defaults; headless has no `renderer` (type test); wiring order;
    `onSystemError` policies; `loadLevel` validation;
  - `automation_test.ts`: the whole API headless;
  - `errors_catalog_test.ts`;
  - `layering_test.ts`: runs `deno info --json packages/engine/mod.ts` and walks only **static**
    edges (`deno info` also lists literal dynamic imports, marked `isDynamic`, which are allowed):
    no `three`/`npm:three` specifier and no `@toyart/editor` module may be reachable; every module
    under `packages/core/` imports only `packages/core/` modules;
  - `type_maps_test.ts`: (1) `testdata/type_maps/workspace_game.ts` augments `@toyart/engine` and
    uses every typed API; the normal `deno task check` checks it. (2) The test copies it into a temp
    directory outside the repo with a generated `deno.json` whose import map points every
    `@toyart/*` at the absolute `file://` URL of `packages/<name>/mod.ts` (Client Sync style) and
    runs `deno check` there: must pass. (3) It writes a broken copy (augmentation removed) next to
    it: `deno check` must fail with TS2353 at the `spawn({ mover })` line. Broken fixtures never live
    in the repo, because `deno task check` would fail on them, and nested `deno.json` files inside
    the workspace would have to be workspace members.
- **lint:** `tools/lint/no_nondeterminism_in_tick.ts` (Deno lint plugin) and its test. The rule
  reports `Date.now()`, `performance.now()`, `new Date()` and `Math.random()` inside (a) the `run`
  of a `defineSystem({...})` call whose `phase` is absent or `"preTick"`/`"tick"`/`"postTick"`, and
  (b) function values of a `systems: {...}` object literal passed to `definePlugin` or
  `defineBehavior`. It is syntactic and does not follow calls into helpers.
- **C#:**
  - `SeededRandomVectorTests` and `SeedDerivationTests` (every vector and both error codes);
  - `ToyArtLogCategoriesTests` (prefix rule).

> **Implementation note (stream A).** `schema_types_test.ts` covers every listed case except the
> quaternion tween path, which needs `@toyart/animation` and so belongs to the animation tests (core
> may not import animation). `world_types_test.ts` holds the World-API cases (typo key, wrong field
> type, readonly keys, raw number as EntityId, unknown Resource).

### 14.3 PERF-05: bench and allocation gate

Benches (`deno task bench` = `deno bench packages/`, report only, not in `ci`). Each lives in the
package it measures, because core may not import input or animation:

- `core/src/ecs/query_bench.ts`: iterating a declared 10,000-Entity, 2-Component query with a small
  write (index loop and `for...of`); `simulation.step(1)` with that System; `events.read` on an
  empty channel;
- `input/src/input_bench.ts`: `input.axis`, `pressed`;
- `animation/src/tween_bench.ts`: `animation.tweens` advancing 1,000 tweens.

The gates are `core/src/ecs/query_alloc_test.ts` (the exit criterion), `input/src/input_alloc_test.ts`
and `animation/src/tween_alloc_test.ts`. They run as the new task `deno task test:alloc` =
`deno test --v8-flags=--expose-gc,--min-semi-space-size=64` followed by those three paths, added to
`deno task ci` (plus the helper's own test; see the CI-fix note below). Under plain `deno test` they are ignored (`ignore: typeof gc !== "function"`, now `ignore: !canMeasureAllocation`). Each
gate runs this procedure per scenario (query gate: 10,000 Entities, a declared query,
`simulation.step(1)` with no structural changes; input gate: `step(1)` with an injected Axis and
Action; tween gate: `step(1)` with 1,000 running tweens that neither start nor finish):

1. Warm up 200 iterations, then `gc()`, then `h0 = Deno.memoryUsage().heapUsed`.
2. Run 1,000 iterations. `h1 = heapUsed` (no GC in between, thanks to the 64 MB semi-space). Assert
   `h1 − h0 < 8 KiB` (allocation).
3. `gc()`, `h2 = heapUsed`, assert `h2 − h0 < 64 KiB`. This is the exit criterion: no heap growth.

A day-0 probe on Deno 2.9.5 measured about 2.5 KB baseline for both loop styles, and about 3.9 MB
for 100 small allocations per iteration, so the thresholds separate clean code from leaks with a
wide margin.

> **Implementation note (stream E).** 200 warm-up iterations are too few in a fresh isolate: V8
> still tiers functions up (Maglev, then TurboFan) during the measured window, and the compilers'
> allocations (about 600 KB for `step(1)`) land on the heap. `input_alloc_test.ts` warms up 2,000
> `step(1)` calls for the injection scenario and 100,000 for a second scenario that also reports
> device state every Frame (buttons, a stick, mouse delta and wheel, as the adapters do); both are
> stable over repeated runs. Two V8 effects matter for every gate: a double written into a
> captured `let` is boxed on each write (keep accumulators in object fields), and a fractional
> number returned by a call V8 does not inline (a 1D `axis()` read) or loaded from a field by the
> reading System can be copied into a fresh 16-byte number. That cost belongs to the reading code
> (it applies to Component fields too), so the input scenarios use whole-number values; the input
> runtime itself stores everything in place (a `Float64Array` for analog values, reused Vec2s).

> **Implementation note (stream B).** Measured with a full `createSimulation` (10,000 Entities, one
> declared query System, `step(1)`): steady-state allocation is ~0, but after only 200 warm-up
> steps V8 is still tiering the loop and World plumbing (`#runPhase`, `beginPhase`/`endPhase` reach
> Maglev inside the measured window), and the compiled code alone adds ~10-15 KB to `heapUsed`, over
> the 8 KiB allocation threshold. With 1,000 warm-up steps the same scenario measured ~2.7 KB. The
> query gate should warm up at least 1,000 iterations (heap-growth threshold unaffected: ~6 KB).

> **Implementation note (stream A).** Compiled code counts toward `heapUsed`, so the first scenario
> in a process measured one-time JIT output (about 15 KB) as allocation. `query_alloc_test.ts` first
> runs each scenario's code on a throwaway 1,000-Entity Simulation for 3,000 steps, then applies the
> procedure above unchanged (200 warm-up iterations, same thresholds). Each loop style is its own
> System function: an index loop and a `for...of` loop in one function allocated about 31 bytes per
> Entity per step on Deno 2.9.5, while each on its own allocates nothing. Measured: about 5 KB
> (index) and 3 KB (`for...of`) over 1,000 steps, retained growth about 0.

> **Implementation note (stream F).** The tween gate warms up 1,000 steps instead of 200, for the
> reason stream B describes: at step 200, `animation.tweens` and the scheduler were still tiering up
> inside the measured window (about 15 KB of compiler output); after 1,000 steps it measured about
> 2.8 KB, with retained growth below 0. Thresholds are unchanged. Three V8 effects shaped the tween
> code, each measured at about 16 bytes per tween per Tick before the fix: (1) a double passed to or
> returned from a function V8 does not inline is boxed, so the easing curves exchange `t` and the
> result through a `Float64Array` and live in one function body; (2) a keyed store
> (`holder[key] = value`) that has seen more than one (shape, key) pair boxes the double, so writes to
> `x`/`y`/`z` leaves use named stores and only other number leaves use one keyed store (allocation-free
> while a Game tweens a single such field shape, otherwise one heap number per write); (3) object
> literals with the same keys in the same order share hidden classes, and the `tweens` schema's
> `field.object({ id, path, ... })` literal holds descriptor objects under exactly the tween keys, so
> `tween()` builds each tween object property by property from `{}` to keep its number fields
> unboxed.

> **Implementation note (CI fix).** The first Linux CI run failed the query gate (index loop: 24,208
> bytes over 1,000 steps), and two reviews found more. All three gates now call one shared helper,
> `assertNoAllocation` from the test-only entry point `@toyart/core/testing`
> (`packages/core/src/testing/allocation_gate.ts`, tested by `allocation_gate_test.ts` under
> `test:alloc`). The requirements of steps 1 to 3 are unchanged (warm-up of at least 200, one window
> of 1,000 iterations under 8 KiB, retained growth under 64 KiB); how they are measured changed:
>
> - **Only JS objects count.** `heapUsed` includes V8's machine code and its metadata, and when V8
>   tiers code up depends on the platform; each new Simulation also brings fresh closures that tier
>   up again, so stream A's throwaway warm-up Simulation did not cover the measured one. The helper
>   sums the per-space numbers of `node:v8` `getHeapSpaceStatistics()` without the code, trusted
>   and read-only spaces, and subtracts what the snapshot call itself allocates (about 3.9 KB, the
>   smallest of three back-to-back pairs). Clean steps now read between -0.8 KB and 0.
> - **The heap is settled before each window:** `gc()`, one event-loop turn, `gc()`. Without the
>   turn, V8 finished pending heap work inside the first window and `heapUsed` jumped by 180 to
>   550 KB in either direction.
> - **A disturbed window does not count.** If any object space shrank during the window, or it ends
>   more than 2 KB below zero, something other than the code under test changed the heap (a
>   shrinking space can hide real growth in another). It is measured again, up to 3 times, and
>   never counts as a pass. A hostile probe (two Simulations first, then a tween step that
>   allocates one array per step) passed the earlier versions of the helper in 1 to 2 of 70 runs;
>   it now fails in 100 of 100.
> - **What one window can and cannot show.** It catches allocation on every iteration (one small
>   object per step fails clearly) and any growth that happens inside the deciding window. It cannot
>   promise to catch a container that only reallocates now and then (an array with spare capacity),
>   or a one-time allocation in a window that was set aside as disturbed; the retained check only
>   sees growth inside the deciding window. The gate is about the steady state of a hot path.
> - **Warm-up still matters.** Not counting compiler output does not make unoptimized code clean:
>   with 200 warm-up steps the `for...of` scenario can still allocate (unoptimized code boxes
>   numbers). The query gate warms up the measured Simulation for 1,000 steps (stream B); the tween
>   (1,000) and input (2,000 and 100,000) warm-ups are unchanged. `warmUp` below 200 is a
>   `RangeError`, and the helper is `async`, so the gate tests are too.
> - **`for...of` over a Query really allocated** in about one process in 40 (see the CI-fix note in
>   §3.5); `QueryIterator` fixed that at the source.
>
> Locally (Windows) the full `test:alloc` passed 50 times in a row with the final helper; the
> first Linux run is CI.

### 14.4 Playwright plan (QA-03)

- **Dependency.** `"playwright": "npm:playwright@<exact>"` goes in the root import map. Pin the newest
  release that is at least two weeks old at implementation time. Implementation note (stream 0):
  pinned to `1.63.0`, whose Chromium build (revision 1243) matches the browsers already installed on
  the development machine; bump it together with `e2e:install`.
- **Tasks** (root `deno.json`, so the version string lives only in that file, as AGENTS.md requires):
  - `e2e:install` = `deno run -A npm:playwright@<exact> install --with-deps chromium` (same version
    as the import map);
  - `e2e` = `deno run -A apps/sandbox/e2e/serve_and_test.ts`.
- **`serve_and_test.ts`:**
  1. if `TOYART_E2E` is not `"1"`, prints `e2e skipped (set TOYART_E2E=1)` and exits 0;
  2. runs `deno task build`;
  3. starts `vite preview --port 4173 --strictPort` (via `deno run -A npm:vite preview`);
  4. waits for the port;
  5. runs `deno test -A` with every `apps/sandbox/e2e/*.e2e.ts` file listed explicitly (a directory
     argument would match none, because `deno test` only collects `*_test.ts`/`*.test.ts`);
  6. stops the server and exits with the test's code.
- **CI.** `deno task ci` ends with `&& deno task e2e`, so it is wired into `ci` but skips locally
  unless `TOYART_E2E=1`. The CI workflow sets `TOYART_E2E=1` on the Linux job and runs
  `deno task e2e:install` before `deno task ci`.
- **Rendering.** CI uses `?renderer=webgl2` with SwiftShader flags. A WebGPU variant
  (`?renderer=webgpu`) exists as `hello.webgpu.e2e.ts`, skipped unless `TOYART_E2E_WEBGPU=1`
  (manual or GPU runners).
- **Fallback.** If Playwright under Deno fails on a platform, `@astral/astral` replaces only the
  launcher lines. The `window.__toyart` calls stay identical.

> **Implementation note (stream H).** Playwright 1.63.0 under Deno's npm compatibility works on
> Windows 11 and is expected to on Linux CI (Chromium headless shell, `--use-angle=swiftshader`).
>
> - Both e2e files share `e2e/hello_scenario.ts` (not a test module). Beyond §12.6 it asserts the
>   browser toy's transform after the 60 injected Ticks equals a headless Game's bit for bit
>   (invariant 6), the capture size, `paused`, and no `pageerror`. `hello.webgpu.e2e.ts` also reads
>   `TOYART_E2E_CHANNEL` (for example `msedge`, where Playwright's Chromium has no WebGPU adapter);
>   with `TOYART_E2E_WEBGPU=1 TOYART_E2E_CHANNEL=msedge` it passes locally.
> - `serve_and_test.ts` ends in `_test.ts`, so `deno test apps/` loads it as a test module. Its steps
>   run only under `import.meta.main`, so loading it registers nothing (before this guard,
>   `TOYART_E2E=1 deno task ci` ran the e2e build from inside `deno task test`).
> - `apps/sandbox/vite.config.ts` wraps `@deno/vite-plugin` 2.0.4's `resolveId` to turn Windows
>   backslash paths into forward slashes. Without it, a module reached both as `@toyart/core` and by a
>   relative path was bundled twice on Windows (two copies of core: the automation log book never saw
>   the Simulation's records). `index.html` declares an empty favicon so browsers do not log a 404.
> - The sandbox assigns `globalThis.game` before `await game.start()`, so it exists as soon as
>   `__toyart.state().ready` is true.

---

## 15. Implementation order for parallel work

| Stream                    | Owns                                                                                                                                                                                                                                                                                                                                                                                                                                      | Depends on                                |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| **0. Contract skeleton**  | day 1, one engineer, merged first: every public type and signature in §3–§8 as compiling stubs (`throw new Error("not implemented")`), `type_maps_test.ts` + fixture, error catalogs, `docs/errors.md` headings, **fully implemented** (everyone throws and logs through them): `ToyArtError`, `defineErrors`, `didYouMean`, logger; root `deno.json` task and import-map changes (§16), ADRs 0024–0027, CONTEXT.md and overview.md edits | —                                         |
| A. ECS                    | schema, field values, World (incl. `ensure`), queries, command queue, built-ins, hierarchy, `query_bench`/`query_alloc_test`                                                                                                                                                                                                                                                                                                              | 0                                         |
| B. Loop                   | phases, scheduler, registry, Systems/Plugins, time, Simulation, events, debug draw buffers                                                                                                                                                                                                                                                                                                                                                | 0 (integrates with A via World interface) |
| C. Random + C#            | murmur3, deriveSeed, SeededRandom, vector file, C# port and tests, C# diagnostics/log categories                                                                                                                                                                                                                                                                                                                                          | 0                                         |
| D. Style                  | StylePreset, schema, validator, Diorama preset, resolve*, plugin                                                                                                                                                                                                                                                                                                                                                                          | 0                                         |
| E. Input                  | bindings, Input/GameInput, `getGameInput`, latching, injection, `DeviceTargets`/`attachDevices`, DOM adapters, touch controls, input bench/gate                                                                                                                                                                                                                                                                                           | 0, B (phase awareness)                    |
| F. Animation              | easing, NumericPath, tweens, system, tween bench/gate                                                                                                                                                                                                                                                                                                                                                                                     | 0, A                                      |
| G. Render                 | components, pure helpers (toon params, camera pose, light params, layer culling, quality, `encodePng`), backend, sync, materials, lights, culling, capture, debug draw                                                                                                                                                                                                                                                                    | 0, D                                      |
| H. Engine + sandbox + e2e | createGame, Level, URL options, Overlay root, automation, overlay, sandbox, Playwright tasks and CI job, `tools/lint` rule, features.md/roadmap/style-system.md/README updates                                                                                                                                                                                                                                                            | all                                       |

Streams A–G each test against the stubs from stream 0, and replace only their own stubs.

> **Implementation note (stream 0).** Besides the table row, stream 0 shipped: the math helpers
> (§3.12 note), `engine/src/errors_catalog_test.ts` and `engine/src/layering_test.ts` (both pass on the
> skeleton), descriptor-building `field.*`/`define*` helpers (§3.2 note), the §9.5 vector file, the
> skip step of `serve_and_test.ts`, and placeholder (ignored) bench, allocation-gate and e2e files so
> every task in §16 runs. Each catalog file also exports its templates (`coreErrorTemplates`,
> `renderErrorTemplates`, ...) for the catalog test; they are not re-exported by any `mod.ts`.
> `ToyArtError`'s constructor takes one `ToyArtErrorInit` object (`docs`, `details`, `problems`
> optional; a `cause` parameter of a catalog entry becomes the error's `cause`). `captureLogs()`
> keeps the default console sink quiet while a capture is active. The `*Info` constants of the
> packages with real APIs moved to `src/package_info.ts`, so every `mod.ts` is re-exports only.
> Internal files whose behaviour belongs to another stream (`command_queue.ts`, the input DOM
> adapters, the render backend files, `url_options.ts`, `dev/debug_overlay.ts`) are module stubs;
> their owners choose the internal signatures. The sandbox's `src/` files are left to stream H.

---

## 16. Doc, ADR and stub changes shipped with M01

**New ADRs.** Accepted ADRs are not edited.

- **0024 "Component typing and registration":**
  - string names;
  - schema-inferred types through declaration merging on `@toyart/engine`;
  - Plugins as the only registration path;
  - Behaviors as registry-marked Components;
  - it supersedes the `registerComponent`/`registerSystem` wording in ADR 0006.
- **0025 "System context, phases and deferred structural changes":**
  - `(world, ctx)` with phase-typed time, declared queries and declared event reads;
  - the single structural-change rule;
  - event delivery semantics;
  - the stepping contract;
  - it supersedes ADR 0005's `(world, time) => void` signature (everything else in 0005 stands).
- **0026 "Seeded PRNG and seed derivation shared by TS and C#":** xoshiro128\*\*, murmur3 seeding,
  the deriveSeed encoding, and the versioned vector file.
- **0027 "Actionable errors and error-code ranges".**

**Other changes:**

- **CONTEXT.md.** Add:
  - **Resource**: a typed World singleton that is not an Entity, read with `world.resource(name)`.
    Reword Asset's "Avoid: Resource" to "Resource (that is an ECS singleton)".
  - **Query**, **Phase** and **Label** (a named ordering group of Systems).
  - On **Tick**: "clients simulate at 60 Hz by default".
  - On **Plugin**: "A bundle of Components, Resources, events, Systems and Behaviors" (it now
    registers Resources and events too).
- **docs/architecture/overview.md.**
  - §4: replace the phase list with `input, preTick, tick, postTick, preRender, render, postRender`,
    mapping the old names to phases and labels as in the table after this list.
  - §2: redraw the style arrows as `render → style`, `animation → style`, `audio → style`, and
    `style → core`.
  - Link this document.
- **docs/roadmap/m01-hello-toy-world.md.**
  - The exit criterion now reads "injects the `move` **Axis** for 60 ticks".
  - The goal's "through named Actions" now reads "through named Actions and Axes".
  - Link this document.
- **docs/features.md.**
  - CORE-03: `world.query({ with, without })`, hooks `onEntityAdded`/`onEntityRemoved`.
  - CORE-04: `(world, ctx) => void` and `defineSystem`.
  - CORE-08: `definePlugin`/`defineBehavior` replace `registerBehavior`.
  - CORE-09: plain-object helpers structurally compatible with three.js, no wrapping.
  - CORE-15: `createGame({ container, perspective, style, plugins, level, ... })`.
  - REN-04: default pitch from the Style Preset (Diorama 52°).
  - Status of each M01 row as it lands.
- **docs/art-style/style-system.md.** Record the CameraStyle refinements (`near`, `far`,
  `deadZone`, `targetHeight`).
- **docs/errors.md.** New file, with one heading per code in §10.3.
- **docs/adr/README.md.** List ADRs 0024–0027.
- **Root `deno.json`.**
  - imports: `"playwright": "npm:playwright@<exact>"`;
  - `lint.plugins: ["./tools/lint/no_nondeterminism_in_tick.ts"]` (the plugin file references
    `lib="deno.unstable"` for the `Deno.lint` types);
  - `fmt`, `fmt:check`, `lint`, `check` and `test` tasks gain the `tools/` path;
  - `test` becomes `deno test --allow-read --allow-write --allow-run=deno --allow-env packages/ apps/ protocol/ tools/`
    (owner decision: narrow permissions instead of `-A`; `layering_test` and `type_maps_test` run
    `deno` subprocesses and write temp files, which these flags cover);
  - new tasks `test:alloc`, `bench`, `e2e`, `e2e:install` (§14.3, §14.4);
  - `ci` becomes `fmt:check && lint && check && test && test:alloc && codegen:check && build && e2e`.
- **CI workflow.** The Linux job sets `TOYART_E2E=1` and runs `deno task e2e:install` before
  `deno task ci`.
- **Stubs.**
  - `packages/engine/mod.ts`: `GameMode`/`mode` become `Perspective`/`perspective`.
  - `StylePresetName` becomes `StylePresetId` (re-exported from style).
  - `packages/core/README.md`: phases updated.
  - Each package README: responsibilities and the "Must NOT" lists, matching §2.

> **Implementation note (stream H).** The `check` task is `deno check packages/ protocol/ tools/ &&
> deno check apps/` (see the §3.1 note on augmentation order). The CI workflow's Linux `deno` job sets
> `TOYART_E2E: "1"`, runs `deno task e2e:install` before `deno task ci`, and its timeout grew from 15
> to 25 minutes. features.md gained a pointer to the per-milestone status, which the M01 roadmap page
> records in a "Feature status" table (CORE-09 without matrices and DEV-08's remainder, per the owner
> decisions).

Overview §4 phase mapping:

| Old name     | Phase             | Label (M02/M09)  |
| ------------ | ----------------- | ---------------- |
| net-receive  | preTick           | netReceive       |
| gameplay     | tick              | before physics   |
| physics      | tick              | physics          |
| post-physics | postTick          | physicsWriteback |
| animation    | postTick          | animation        |
| net-send     | postTick          | netSend (last)   |
| render       | preRender, render | render.*         |
| ui           | postRender        | —                |

---

## 17. Deferred to later milestones

| Milestone                          | Seam left in M01                                                                                                                                                                                                                  | What plugs in                                                                                                                                                                                                                                                                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M02 physics                        | labels `physics` and `physicsWriteback` (already referenced by `animation.tweens`); query-hook derived-state pattern; `floatingOrigin` and `toOriginRelative`; `mesh.offset.scale` for PHY-13 squash; tweens on any numeric field | `physicsPlugin` registers `rigidBody`/`collider`; Rapier bodies via `onEntityAdded`/`onEntityRemoved`; `physics.step` in `tick` (label `physics`); writeback in `postTick` (label `physicsWriteback`); Axis Locks from `Perspective`; Character Controller uses `input` and `ctx.dt`.                                       |
| M03 style                          | `StyleState.version`; shared uniforms; fixed band layout                                                                                                                                                                          | `storybookPreset`, Preset Blend layers (STY-04) behind `StyleState` without changing its shape; string palette ids in overrides (lifts TAE4004); Quality Preset `auto` benchmark.                                                                                                                                           |
| M04 Levels, Prefabs, serialization | `SpawnData` = Level entity shape; `LevelDefinition.entities`; closed `FieldDef` union with `assertNever`; `entity` and `tick` field kinds; `validateData`/`createData`; tweens and timers as data                                 | `@toyart/world` takes over `defineLevel`/`loadLevel` (same signature) and loads `*.level.json`; `ComponentDefinition` gains additive `version`, `migrate`, `persist`; stable ids (CORE-12) as a `uid` Component; `entity` fields remapped on load; `SeededRandom.getState` in Saves; `GameOptions.startLevel` becomes live. |
| M05 UI and input contexts          | one implicit `gameplay` Binding Context; Overlay root `div[data-toyart-overlay]`                                                                                                                                                  | Binding Context stack (`push`/`pop`), rebinding persistence, Glyphs from `input.device`, Overlay Slots in `@toyart/ui`.                                                                                                                                                                                                     |
| M08 editor inspector               | `RegistryView` (docs, field kinds, units, ranges, `behavior` flag); render's compare-every-Frame sync; `game.time.pause()`; dynamic `openEditor()`                                                                                | Schema-driven inspector edits Component data in place; Edit Mode = paused + `editor` Binding Context; additive per-field editor hints in `FieldBase`; Behavior hot reload re-registers through the registry (EDT-26).                                                                                                       |
| M09 networking                     | schemas on Components and events; float64 World Positions; per-reader event cursors; Tick-latched input in `input.latch`; deterministic per-System random                                                                         | `ComponentDefinition.replicate` and per-field net hints (additive); an `owner` Component; net-id map next to `EntityId`; Prediction replays latched input per Tick; labels `netReceive`/`netSend`; a change-observer stream (`world.observe`) added additively for replication diffs.                                       |
| M13 Floating Origin and streaming  | `floatingOrigin` Resource with `version`; render sync subtracts it every Frame; `transform` is always absolute; `deriveSeed(worldSeed, "chunk", x, z)` with int64-safe parts; `Simulation` is DOM-free for workers                | Recenter changes only `floatingOrigin` between Ticks and shifts Rapier bodies once; Chunk streaming spawns/despawns through the same World API; Cosmetic Generators in workers use `createSimulation` or `SeededRandom` directly.                                                                                           |
| DEV-14 / DEV-16                    | `game.registry` / `__toyart.registry()`; `__toyart.entity()`                                                                                                                                                                      | `deno task catalog` writes the registry snapshot as JSON; World dump serializes `world.entities` through the schemas.                                                                                                                                                                                                       |
| CORE-09 matrices (owner decision)  | plain-object `vec2`/`vec3`/`quat` helpers; render uses three.js matrices internally                                                                                                                                               | A core `mat4` helper is added additively when a simulation-side need appears.                                                                                                                                                                                                                                               |
| DEV-08 remainder (owner decision)  | `engine.overlay` panel in the Overlay root (FPS, frame ms, Ticks, backend, Entities, draw calls, triangles, heap)                                                                                                                 | The frame-time graph with the features that need it; network stats with M06/M09 networking; Chunk states with M13 streaming.                                                                                                                                                                                                |
