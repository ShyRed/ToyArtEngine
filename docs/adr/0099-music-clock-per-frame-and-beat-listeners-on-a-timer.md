# 0099. Gameplay reads the Music Clock per Frame; beat listeners run on a timer at the heard time

- Status: Accepted
- Date: 2026-12-06

## Context

AUD-07 asks for a sample-accurate BPM, bar and beat clock exposed as events and a `musicTime`
Resource, and the M15 exit criterion measures beat events within 5 ms of the scheduled audio time
over 60 s in a browser. ECS Systems run once per Frame (about 16.7 ms apart), so an event emitted by
a System can be up to a Frame late. The audio clock (`currentTime`) runs ahead of what the Player
hears by the output latency, which differs between devices.

## Decision

- **The clock is the score's tempo map anchored on the audio clock.** Beats are counted from the
  start of the current music; plain tracks with a `bpm` drive the clock too.
- **Everything uses the heard time.** The position is read at the time the sample leaves the
  output: `getOutputTimestamp()` maps context time to `performance.now()`; without it the runtime
  subtracts `outputLatency` (or `baseLatency`) from `currentTime`.
- **Gameplay reads it per Frame.** The System `audio.musicTime` (phase `input`) writes the
  `musicTime` Resource once per Frame and emits a `musicBeat` event for each beat heard since the
  last Frame, and `musicSection` when the heard section changes, so every System of a Frame sees
  the same position (good for animation and VFX, never for authoritative rules).
- **Precise listeners run on a timer.** `game.audio.music.clock.onBeat` and `onSection` listeners
  are called by one `setTimeout` per beat aimed at the beat's heard `performance.now()` time from a
  fresh output timestamp, re-armed if it fires early, never busy-waiting. Each beat is delivered
  once and in order with its `lateMs`.

## Consequences

Positive:

- Systems get a stable, allocation-free snapshot per Frame; code that needs tight timing (a beat
  flash, a UI pulse) gets a callback close to the heard beat.
- Latency compensation follows the device instead of a constant.

Negative:

- Timer precision depends on the main thread: a long task delays callbacks (delivered late, with
  `lateMs`), and background tabs throttle timers (audio is suspended there anyway).
- The 5 ms criterion is measured as a median within ±2 ms and a 95th percentile ≤ 5 ms in a light
  Level, not as a hard bound for every beat in every scene.

## Alternatives considered

- **Port messages from the AudioWorklet at the beat frame.** The worklet knows the frame exactly,
  but the message still waits for the main thread, so delivery is no better than a timer, and the
  processor gains state.
- **Per-Frame events only.** Simple, but up to a Frame late: fails the 5 ms criterion.
- **Busy-waiting to the exact time.** Precise, but burns the main thread.
