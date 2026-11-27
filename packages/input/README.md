# @toyart/input

Device-independent, action-based input for keyboard + mouse, gamepad and touch (INP-01..04).
The binding API contract is [docs/architecture/m01-runtime-api.md §5](../../docs/architecture/m01-runtime-api.md#5-toyartinput-inp-0104).

Status: M01. Actions, Axes, default Bindings, Tick latching, injection, keyboard/mouse/gamepad/touch
adapters and on-screen touch controls.

## Responsibilities

- **Names.** Actions (`jump`, `interact`) and Axes (`move`, `look`, `zoom`) as type maps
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
  on-screen buttons in the Overlay (`touchControls`). Adapters take `DeviceTargets`, never touch
  `window`/`document`/`navigator` themselves, and are tested with fakes.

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
- Allocate in hot paths: reads, `input.poll`, `input.latch` and device reports (PERF-05,
  `src/input_alloc_test.ts`, run by `deno task test:alloc`).
- Import any `@toyart/*` package other than `@toyart/core`.

## Later milestones

- Stacked Binding Contexts (`gameplay`, `menu`, `editor`) and runtime rebinding (M05).
- Device-aware Glyphs from `Input.device`; rumble.

## Dependencies

- `@toyart/core`
