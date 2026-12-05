# 0095. One voice pool with priority stealing; ducking and snapshots as scheduled gain automation

- Status: Accepted
- Date: 2026-12-05

## Context

AUD-02 asks for buses with volume, mute, ducking and snapshots; AUD-03 for 32 voices with
per-sound limits and priority stealing. The exit criteria measure ducking (music −6 dB under a
`voice` sound) in an offline render and test voice stealing headless. Analyser-driven sidechain
ducking is not deterministic offline, and voice caps that differ per bus are hard to reason about.
Audio errors need a code range (ADR 0027 assigns digit ranges; ADRs 0038 and 0055 carved
sub-ranges).

## Decision

- **Graph.** Buses `master`, `music`, `sfx`, `ui`, `ambience`, `voice`. Each non-master bus is
  `input → duck gain → low-pass → volume gain → master`; master is `volume → mono stage → limiter
  → destination`. A reverb send bus (two convolvers for crossfades) returns into master.
- **One pool.** Every `play()` voice (one-shots, looping sounds, ambience emitters) takes a slot in
  one `VoicePool` of `maxVoices` (32; 16 on Quality `low`). A sound over its own limit steals its
  oldest voice; a full pool steals its lowest-priority voice (oldest among equals) or refuses a
  sound of lower priority than every playing voice. Stolen voices fade out over 10 ms. Music
  tracks and ambience beds play on reserved channels outside the pool. The allocator is pure
  TypeScript.
- **Ducking is scheduled.** A duck rule (`trigger` bus, `target` bus, amount, attack, release)
  holds while a trigger voice plays; the runtime knows each voice's start and end, schedules the
  target's duck gain with `setTargetAtTime`, and re-schedules when a later end extends the hold.
  Default rule: `voice` ducks `music` by 6 dB.
- **Snapshots** are named partial mixes (per-bus volume and low-pass) applied with a fade; one is
  active at a time.
- **Mono** sets the master mono stage to one explicit channel (down-mix), so every bus sums.
- **Error range.** Audio takes TAE98xx (digit 9 is shared: 90–93 engine, 94–95 ui, 96 editor,
  97 tooling); procedural SFX errors stay in procgen's TAE79xx.

## Consequences

Positive:

- Ducking and stealing are exact, testable offline and headless, and cost no analysers.
- One cap bounds CPU on every device; Quality `low` halves it.

Negative:

- Ducking follows voice lifetimes, not loudness: a silent tail still ducks until the voice ends.
- Music layers (M15) cannot borrow pool slots; they get reserved channels too.

## Alternatives considered

- **Per-bus voice caps.** Harder to explain; a quiet bus wastes slots another needs.
- **Sidechain compression via `AnalyserNode`.** Level-dependent and non-deterministic offline.
- **`DynamicsCompressorNode` sidechain.** Web Audio has no sidechain input.
