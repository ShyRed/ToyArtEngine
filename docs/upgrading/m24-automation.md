# Upgrading to M24: `game.automation` loads on demand

From: 0.1.0-preview.1 (M21 and earlier). Release page: [0.1.0](0.1.0.md). Changelog:
[Unreleased](../../CHANGELOG.md). Contract: M24 §5.1 of
[m24-runtime-api.md](../architecture/m24-runtime-api.md); decision:
[ADR 0135](../adr/0135-dev-only-and-post-join-code-behind-lazy-entries.md).

## Breaking changes

### `game.automation` can be `null`; `game.loadAutomation()` loads it

The automation object (`window.__toyart` in the browser) was built in every Game, so its code was
part of every production build's first request, also of Games that never expose it. It now loads
from a lazy entry (PERF-21):

- `game.automation` is `ToyArtAutomation | null`. It is `null` until the automation code is
  loaded.
- `game.loadAutomation(): Promise<ToyArtAutomation>` loads it once and returns the object; every
  later call returns the same object. It works before `start()` and on headless and browser Games.
- A **browser Game with automation on** (dev builds, `?automation=1` in an automation build, or
  `createGame({ automation: true })`) loads it during `start()`, alongside the renderer and the first
  Level, and installs `window.__toyart` before `start()` resolves. Code that runs after
  `await game.start()` in such a Game finds `game.automation` set, and `__toyart.state().ready`
  means what it meant before.
- A **headless Game** loads it on the first `loadAutomation()`. `createTestWorld()` (from
  `@toyart/engine/testing`) awaits it, so `world.game.automation` is set in every Test World.
- A plain production build without automation never downloads the automation code.

What to change in a Game: wherever code reads `game.automation` outside a Test World, await
`loadAutomation()` once and keep the object.

Before:

```ts
const game = createGame({ headless: true, project, level: "level.yard" });
await game.start();
const [toy] = game.automation.find({ name: "toy" });
const hash = game.automation.stateHash();
```

After:

```ts
const game = createGame({ headless: true, project, level: "level.yard" });
await game.start();
const automation = await game.loadAutomation();
const [toy] = automation.find({ name: "toy" });
const hash = automation.stateHash();
```

Code that only compares the object, such as `window.__toyart === game.automation`, keeps working:
both sides are unset in a Game without automation.

Console Commands and Plugins that call automation members from a Console Command's `run` should
await `game.loadAutomation()` there too (the built-in `level` command does).

## Data migrations

None. No document, save or server data changes.

## Codemods

None. TypeScript reports every read of a member of `game.automation` as "possibly 'null'"
(TS18047) after the upgrade, which lists the places to change.
