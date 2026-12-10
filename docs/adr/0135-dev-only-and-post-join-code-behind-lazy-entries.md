# 0135. Dev-only and post-join startup code moves behind lazy entries

- Status: Accepted
- Date: 2026-12-10

## Context

The eager bundle has grown since M05 by 87.8 kB (sandbox) and 85.2 kB (demo). M21 raised the
`check:bundle` cap from 80 to 90 kB for one milestone. M22 will add design tokens, fonts, icons and
Screens v2 to startup.

Two kinds of eager code are not needed to show the first playable Frame:

- **The automation object.** It is built in every Game, but only dev tools, tests and tools use it.
- **The realtime client and replication.** They are only needed once a Room is joined.

## Decision

- **Order.** Startup code moves behind lazy entries in this order, and stops when both apps are at
  or under 76 kB of growth:
  1. **Automation.** `createAutomation` and its members load from a lazy entry.
     - `game.automation` is `ToyArtAutomation | null`, and `game.loadAutomation()` loads it.
     - A browser Game with automation on loads it during `start()` and installs `__toyart`
       before `start()` resolves.
  2. **Post-join net code.** The `net` Plugin stays as an eager shell. The realtime client and
     replication load from `@toyart/net/realtime` when the first join starts.
     `createRealtimeClient` moves to that sub-export.
  3. **Style resolution.** `@toyart/style/resolve` is loaded by the style Plugin during `start()`,
     with TAE4017 before it.
  4. **Component registration.** Not moved. If the target is still missed, the owner decides;
     the cap is not raised.
- **Upgrade pages.** Each changed synchronous API gets one in `docs/upgrading/`.
- **The cap.** `ENTRY_GROWTH_CAP_BYTES` returns to 80 kB.

## Consequences

Positive:

- Production Games without dev tools stop shipping the automation code at all.
- Single-player Games stop shipping the realtime client in their first request.
- M22 starts with room under the cap.

Negative:

- Three APIs change shape:
  - `game.automation` can be null.
  - `createRealtimeClient` has a new import path.
  - With step 3, the style resolution functions cannot be called before `start()`.
- A join waits for one more chunk on its first use. It loads in parallel with the handshake's
  codec, which is already lazy (M18).

## Alternatives considered

- **Raise the cap again.** It pushes the problem to the release candidate, which would freeze the
  synchronous APIs.
- **A Proxy for `game.automation`.** Synchronous members such as `state()` cannot forward to code
  that is not loaded.
- **Lazy Component registration first.** Plugins are fixed when `createGame` returns. Deferring
  registration would change the Plugin model for a few kilobytes.
