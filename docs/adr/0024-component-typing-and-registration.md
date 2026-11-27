# 0024. Component typing and registration

- Status: Accepted
- Date: 2026-11-27
- Supersedes: the `registerComponent("patrol", schema)` / `registerSystem("patrol", fn)` wording in [0006](0006-code-first-authoring-with-json-assets.md) (everything else in 0006 stands)

## Context

Components are named, plain, serializable data ([ADR 0005](0005-in-house-data-first-ecs.md)). The
same names appear in TS code, Level JSON, the automation API, the editor and (later) the network, so
the identity of a Component has to be one thing everywhere. Game Developers and AI agents should get
full type checking without writing a type twice, and the editor needs a schema (kinds, units, ranges,
docs) for every field. M01 is the first milestone that registers real Components, Systems and
Resources, and several packages register their own (`transform`, `mesh`, `tweens`, `input`, `style`).

## Decision

- **String names everywhere.** A Component is identified by its camelCase name (`"mover"`), which is
  the key on Entity objects, in Level JSON and in automation calls. `id` is reserved.
- **Schema first, type inferred.** `defineComponent(name, { doc, fields })` takes a schema built with
  `field.*` builders. The TS data type is inferred from the schema (`ComponentData<typeof Mover>`), so
  nothing is declared twice. The same mechanism types Resources (`defineResource`) and events
  (`defineEvent`).
- **Declaration merging types the string APIs.** `ComponentTypes`, `ResourceTypes` and `EventTypes`
  (and the input maps `InputActions`, `InputAxes`) are interfaces that code extends by declaration
  merging. Game code adds one line per Component on the module it imports:
  `declare module "@toyart/engine" { interface ComponentTypes { mover: ComponentData<typeof Mover> } }`.
  Engine packages augment `@toyart/core`. After that, `world.spawn({ mover: { speed: 2 } })`,
  `world.query({ with: ["mover"] })` and `e.mover.speed` are fully typed.
- **Plugins are the only registration path.** `definePlugin({ name, components, resources, events,
  behaviors, systems, setup })` bundles registrations; there is no global `registerComponent`.
  System keys are short names, auto-prefixed with the Plugin name (`move` in Plugin `hello` becomes
  `hello.move`). The registry freezes when the Game is created.
- **Behaviors are registry-marked Components.** `defineBehavior({ component, systems })` registers a
  Game Developer's Component (with optional Systems) and marks it `behavior: true`, so the editor can
  attach it by name.
- **Runtime and types stay paired.** A name that is augmented but not registered fails at runtime
  with `TAE1001` and a fix hint; a name that is registered but not augmented fails to compile at every
  typed use. A regression test (`engine/src/type_maps_test.ts`) keeps declaration merging verified,
  both in the workspace and through a Client Sync style import map.

## Consequences

- Positive: one name per concept across code, data, tools and network; schemas drive validation, the
  editor inspector and the catalog; no type duplication; Plugins make a Game's registrations explicit
  and testable (`createGame({ plugins })`), and two Games in one process never share registrations.
- Positive: AI agents can discover everything through the registry (`game.registry`,
  `__toyart.registry()`) with docs and units.
- Negative: declaration merging is a TS feature with sharp edges. With TS 6.0.3, files inside core
  must import the type maps through core's `mod.ts` (see the M01 contract §3.1). If a future
  toolchain breaks augmentation, the fallback is a token overload (`world.query({ with: [Transform,
  Mover] })`) that changes no Component name and no JSON shape; the regression test fails first.
- Negative: renaming a Component is a data migration (unchanged from 0006).

## Alternatives considered

- **Class or symbol identity for Components** (bitECS, many TS ECS libraries). Strong typing for free,
  but names are then a second identity for JSON, automation and the network, and two identities drift.
- **Global `registerComponent`.** Simple, but registrations leak between Games and tests, and the
  registration order is implicit.
- **Declaring the TS type and the schema separately.** Easy to write, but they drift; a compile-time
  equality check would still be needed for every Component.
