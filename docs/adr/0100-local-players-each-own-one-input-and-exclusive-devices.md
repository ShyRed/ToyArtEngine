# 0100. Local Players each own one Input and exclusive devices

- Status: Accepted
- Date: 2026-12-06

## Context

M20 puts two to four Local Players on one device (INP-17, INP-18). M01–M05 built a single `input`
Resource: one set of Action and Axis slots, one Binding Context stack, one Active Device, one
recorder, with device adapters that merge every gamepad into global controls (`Gamepad.South`)
and rumble the last used pad. M05 left two seams for local co-op: `GamepadAdapterOptions.acceptPad`
and `resolveUiInput`. Every Binding, Binding Preset, Glyph, rebinding rule and Input Recording is
keyed by Action name only. A Game with one Player must not notice that co-op exists: same
behaviour, same State Hashes, same bundle cost.

## Decision

- **One full Input per Local Player.** Slot 0 is the existing `input` Resource; slots 1–3 each get
  their own `InputRuntime` built from the same resolved options when they join, disposed when they
  leave. Each has its own Actions, Axes, Binding Context stack, Bindings, Active Device, Tick
  Device, modifiers and recording stream. A Player Character names its Player in
  `playerInput.slot` (Component v2); `engine.playerIntent` reads that slot's Input.
- **Exclusive devices.** A Player owns one gamepad (by its `getGamepads()` index, through
  `acceptPad`), the whole keyboard and mouse, a keyboard half (a Binding Preset), or touch (slot 0
  only). Alone, slot 0 reads every device exactly as before (`any`); when a second Player joins,
  slot 0 is pinned to the device kind it used last, and it is unpinned when it is alone again.
- **Drop-in join on an unused device.** While joining is open, a face button or Start on an
  unassigned gamepad, a confirm key on an unheld keyboard, or Enter for a right-hand keyboard half
  joins the lowest free slot in the Frame it is pressed. The joining press is suppressed in the
  new Input. The Player latches from the next `input.latch` (its `joinTick`).
- **Device loss is a Player state.** A Player whose gamepad disappears is `deviceLost`; its Input
  is released and stays neutral until a button on an unassigned gamepad restores it. The Game
  chooses whether that pauses only this Player (default) or the whole Game.
- **Menus answer to their Menu Owner.** The Player whose press opened a Screen owns it: ui reads
  that Player's Input through `resolveUiInput`, pushes the Screen's context on it, and blocks the
  other Players' Inputs while a blocking Screen is open.
- **Recordings store one stream per Player.** Input Recording format v2 keeps the v1 fields as
  slot 0's stream and adds `localPlayers[]` with `joinTick`, `leaveTick` and the stream of each
  extra Player; v1 files migrate without change.
- **Co-op code loads on demand.** The eager `localPlayers` Resource knows slot 0; the driver
  (assignment, join, loss, per-slot runtimes, multi-stream recording) is the lazy
  `@toyart/input/local`, loaded only when `localPlayers.max > 1`.

## Consequences

Positive:

- Bindings, presets, rebinding, Glyphs, modifiers, contexts and the recorder work per Player with
  no new concepts; every M01–M15 reader of `input` keeps working as slot 0.
- A pad can never drive another Player's Character, and menus cannot be confirmed by another
  Player.
- Single-Player Games keep their exact behaviour and bundle.

Negative:

- Up to four `InputRuntime`s are polled and latched per Frame (each is small and allocation-free).
- Bindings changed by Players 1–3 are session-only in M20.
- Keyboard halves depend on key rollover; the two half presets are conflict-free but cheap
  keyboards may still drop simultaneous keys.

## Alternatives considered

- **One Input with per-pad control names (`Gamepad2.South`).** Every Binding, preset, Glyph and
  rebinding UI would grow a Player dimension, and Actions would need per-Player copies.
- **One adapter per Player feeding the one Input with tagged events.** Still one Action state, so
  two Players pressing jump would be one press.
- **Joining only through a lobby Screen.** Drop-in join is what the feature asks for; a Game can
  still close joining and call `join()` from its own lobby.
