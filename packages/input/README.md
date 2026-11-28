# @toyart/input

Device-independent, action-based input for keyboard + mouse, gamepad and touch (INP-01..05,
INP-11, INP-12). The binding API contracts are
[docs/architecture/m01-runtime-api.md §5](../../docs/architecture/m01-runtime-api.md#5-toyartinput-inp-0104)
and, for the M02 additions,
[docs/architecture/m02-runtime-api.md §9](../../docs/architecture/m02-runtime-api.md).

Status: M02. Actions, Axes, default Bindings (including `dash`), Tick latching, injection,
keyboard/mouse/gamepad/touch adapters, on-screen touch controls, interaction modifiers, the
Tick-latched device, haptics, and Input Recording with replay.

## Responsibilities

- **Names.** Actions (`jump`, `interact`, `dash`) and Axes (`move`, `look`, `zoom`) as type maps
  (`InputActions`, `InputAxes`) that Games extend by augmenting `@toyart/engine`.
- **Bindings.** Physical controls as plain data (`"KeyW"`, `"WASD"`, `"Gamepad.LeftStick"`,
  `{ composite: "1d", negative, positive }`), checked by `parseBinding`; options merge over
  `defaultInputOptions` per name and are validated once (TAE3002, TAE3003, TAE3005).
- **The `input` Resource.** `pressed`/`released`/`held`/`value`/`axis`/`device`. Tick phases read
  the values latched by `input.latch`; other phases read the Frame values from `input.poll`.
  Transitions are counted when they happen, so a tap between Ticks is never missed and a press is
  never reported twice.
- **Injection** (`game.input`, automation, AI agents): `press(action, { ticks })`, `release`,
  `setAxis(axis, value, { ticks })`, `clear`. With `{ ticks: n }` it covers exactly the next n Ticks.
- **Devices** (browser Games, `attachDevices(world, targets)`): keyboard by `KeyboardEvent.code`
  (blur releases everything), mouse buttons, `Mouse.Delta`, `Mouse.Wheel` and optional pointer lock,
  up to 4 standard-mapping gamepads with a radial deadzone, touch stick/drag/pinch, and HTML
  on-screen buttons in the Overlay (`touchControls`); haptics reach the last-used gamepad's
  actuator and `DeviceTargets.vibrate`. Adapters take `DeviceTargets`, never touch
  `window`/`document`/`navigator` themselves, and are tested with fakes.

- **Modifiers** (INP-05), all Tick-based so they replay exactly; read from a frame phase they
  report the last latched Tick:
  - `pressedWithin(action, seconds)`: pressed in this Tick or the previous
    `timer.windowTicks(seconds)` Ticks (0.12 s = 7 Ticks at 60 Hz) and not `consume`d since;
  - `heldFor(action)`: seconds held, including this Tick;
  - `tapped(action)`: released after at most `tapSeconds` (default 0.2; a one-Tick tap counts);
  - `doubleTapped(action)`: a tap whose press came at most `doubleTapSeconds` (default 0.3) after
    the previous tap's press (a third quick tap is another double tap);
  - `chordPressed(a, b, c?)`: the Tick the last of the Actions goes down while the others are held;
  - `consume(action)`: Tick phases only (TAE3009), affects only `pressedWithin`.
- **Tick device.** `tickDevice` is `device` captured by `input.latch`: stable for the whole Tick,
  recorded and replayed. Tick Systems that scale input by device read it, never `device`.
- **Haptics** (INP-11, Resource `haptics`): `play("thud" | "tick" | "buzz" | pattern)` only queues;
  System `input.haptics` (postRender) plays the strongest request of the Frame (largest
  `strong + weak`, ties: the latest), scaled by `intensity`, on the last-used gamepad's
  dual-rumble actuator, or with `navigator.vibrate` on touch from a scaled strength of 0.25. One
  device call per Frame at most, so catch-up Ticks and `step(600)` never spam devices. `muted`
  drops plays (M09 re-simulation), `lastPlay` reports the last accepted play (also headless).
  Headless Games dispatch nothing; missing hardware never throws.
- **Recording and replay** (INP-12, QA-14; format `toyart-input-recording` v1, ADR 0031):
  `startRecording`/`stopRecording` capture the latched Tick views sparsely (only changes;
  one-Tick taps exactly) plus `tickDevice` changes; `replay(recording)` writes the recorded Tick
  views at the start of each latch, overriding devices and injections, then input reverts to the
  devices. `parseInputRecording` validates JSON and lists every problem (TAE3006); recording and
  replay are exclusive (TAE3007). A recording started after Tick 0 stores `meta.startTick`
  (`replayRecording` needs 0). During a replay, Frame-phase reads see the replayed Tick values,
  with `pressed`/`released` only in the Frame that latched them (never doubled).

Units of the relative controls: `Mouse.Delta` and `Touch.Drag` are pixels per Frame (y+ = up),
`Mouse.Wheel` is notches and `Touch.Pinch` steps of 100 px (positive = zoom in). Their Tick value is
everything accumulated since the previous latch. Sticks, D-pad, key composites and `Touch.Stick`
have length <= 1; injected values are used as given.

## Must NOT

- Contain gameplay logic; Systems read Actions and Axes, never raw keys or devices.
- Draw touch controls into the canvas (on-screen controls are HTML in the Overlay; M05's
  `@toyart/ui` takes the Overlay over).
- Touch the DOM at module evaluation, or load device adapters' targets in headless Games
  (`devices: "none"`: only injection drives input).
- Allocate in hot paths: reads, modifiers, `input.poll`, `input.latch`, the empty haptics
  dispatch and device reports (PERF-05, `src/input_alloc_test.ts`, run by `deno task test:alloc`).
  Recording appends entries only when input changes and is not a hot path.
- Change Component data from haptics: they are a Frame side effect only.
- Import any `@toyart/*` package other than `@toyart/core`.

## Later milestones

- Stacked Binding Contexts (`gameplay`, `menu`, `editor`) and runtime rebinding (M05).
- Device-aware Glyphs from `Input.device`.
- Persisted haptics intensity (M05 settings).

## Dependencies

- `@toyart/core`
