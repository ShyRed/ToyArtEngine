# 0092. Audio starts on the first gesture; its runtime loads on demand

- Status: Accepted
- Date: 2026-12-05

## Context

Browsers start an `AudioContext` only after a user gesture (Safari only inside the gesture's event
handler), and a page that keeps playing while hidden wastes battery and annoys Players (AUD-01).
The production bundle check (M06 §16.4) leaves about 1.3 kB of eager growth after M13, while a
mixer, voice pool, synth, music player, zones and SFX presets are tens of kilobytes. Headless Games
(tests, tools) have no Web Audio at all.

## Decision

- **State machine.** `game.audio.state` is `unavailable` (headless, no `AudioContext` in the
  browser, or `audio: false`), `locked` (no gesture yet), `starting`, `running` or `suspended`.
- **Unlock in the gesture.** The eager part of `@toyart/audio` listens once (capture, passive) for
  `pointerdown`, `keydown` and `touchend` on `window` and creates and resumes the one
  `AudioContext` synchronously inside that handler; nothing creates an `AudioContext` earlier.
- **Hidden pages suspend.** `visibilitychange` to hidden suspends the context; visible resumes it,
  only after the unlock.
- **Lazy runtime.** Everything that makes or plays sound lives in `@toyart/audio/runtime` and
  `@toyart/procgen/sfx`, loaded with `import()` while the Game starts (not awaited) and never
  reachable from an eager module. The eager part is Components, the `audio` asset loader (it keeps
  encoded bytes), the facade `game.audio`, the lifecycle and the Systems' delegating shells.
- **Before the unlock** one-shots are dropped (`play` returns 0); loops, music, ambience beds and
  `audioSource` autoplay start at the unlock. Decoding and SFX rendering may run before the unlock
  in an `OfflineAudioContext`, which needs no gesture.
- **Headless** registers the Components and the facade, so Levels load and Game code runs
  unchanged, and plays nothing.

## Consequences

Positive:

- No autoplay warnings, no sound in a hidden tab, identical behaviour in every browser that
  requires transient activation.
- The startup bundle grows by Components and a thin facade only.
- Headless tests of Game code that calls `game.audio.play` need no fakes.

Negative:

- The first sound of a session can never come before the first click or key press (a Game cannot
  play a title jingle on page load).
- Two places (eager shell, lazy runtime) for one feature; the shell must stay thin, which the
  bundle check enforces.

## Alternatives considered

- **Create the context at startup and resume on a gesture.** Chrome logs a warning per page and
  Safari still needs the resume inside the handler; nothing is gained.
- **Load the runtime on the first gesture.** Delays the first sound by a network round trip, and
  Safari's transient activation is gone by the time the module arrives.
- **Keep audio eager.** Over the bundle cap by an order of magnitude.
