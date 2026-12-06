# 0103. The gameplay kit is an opt-in engine entry: local rules offline, server-validated rules online

- Status: Accepted
- Date: 2026-12-06

## Context

M16 adds a gameplay kit (interactables, collectibles, checkpoints, Signals, health, NPCs,
Spawners, enemies, dialogue, Build Mode, World Transformation Events). The milestone page asks
that each piece stays small and replaceable and that Games can ignore the kit entirely. The eager
bundle of the sandbox and demo has about 0.8 kB left under its 76 kB cap. Some kit rules must
resist cheating online (item grants, dialogue state, spawns), while offline play, headless tests
and examples have no server.

## Decision

- **One opt-in entry.** The kit lives in `@toyart/engine/kit` (`packages/engine/src/kit/`). A Game
  installs it with `createKitPlugin(options)` (all features) or picks single features from
  `kitPlugins`. Nothing in the eager engine imports it; a Game that does not import it is
  unchanged, State Hashes included. The default Screens (`@toyart/engine/screens`) and the TS test
  kit (`@toyart/engine/testing`) follow the same rule.
- **Every feature is a Behavior.** Plain-data Components plus kit Systems; a Game may leave a
  feature out and drive the same Components with its own Systems.
- **Simulate only where allowed.** Kit Systems change an Entity only when `kitSimulatesHere` is
  true: offline, or online when this client owns it (the delegated Owner of an NPC, the Player's
  own Character) or it is not networked. Other Entities are reached through Owner-routed messages
  (`Damage`) or Game Actions.
- **Offline local, online validated.** Offline, the kit applies its rules on the client. Online,
  the cheat-relevant rules are built-in Game Actions answered by engine Rule Handlers (`PickUp`,
  `ChooseDialogue`, `Defeat`, `BuildPlace`, `BuildRemove`) or server built-ins (Spawners,
  transformations), with item ids, dialogue graphs and stages read from Project content by the
  server. The client gives optimistic feedback and rolls back on rejection.
- **Hit-stop** holds Ticks only offline; online it is presentation only, because a Room cannot
  pause for one client.

## Consequences

Positive:

- Games and AI agents get working building blocks without paying for them when unused.
- The same Components work offline (tests, examples, single-player prototyping) and online.

Negative:

- Two implementations of some rules (TS offline, C# online), kept in step by shared fixtures (the
  Spawner schedule) and starter tests on both sides.
- Online pickups and dialogue choices with effects wait for one round trip.

## Alternatives considered

- **Kit in the eager umbrella entry.** No bundle headroom, and Games could not ignore it.
- **A separate `@toyart/kit` package.** It would need `game.actions`, `game.room` and the settings
  store from the umbrella and invert the layering.
- **Client-trusted rules online.** Contradicts ADR 0008 for inventory and quest-like state.
