# @toyart/input

Device-independent, action-based input for keyboard + mouse, gamepad and touch (INP-01..09,
INP-11..13, A11Y-01). The binding API contracts are
[docs/architecture/m01-runtime-api.md §5](../../docs/architecture/m01-runtime-api.md#5-toyartinput-inp-0104),
for the M02 additions
[docs/architecture/m02-runtime-api.md §9](../../docs/architecture/m02-runtime-api.md), and for the
M05 additions [docs/architecture/m05-runtime-api.md §8](../../docs/architecture/m05-runtime-api.md), and
for the M20 Local Players [docs/architecture/m20-runtime-api.md §3–§7](../../docs/architecture/m20-runtime-api.md),
and for the M18 Touch Layouts and hold-to-toggle
[docs/architecture/m18-runtime-api.md §12, §13.6](../../docs/architecture/m18-runtime-api.md).

Status: M20. Actions, Axes, default Bindings (including `dash`, `pause` and the six menu Actions),
Tick latching, injection, keyboard/mouse/gamepad/touch adapters, on-screen touch controls inside
the safe areas, interaction modifiers, the Tick-latched device, haptics, Input Recording with
replay, Binding Contexts, runtime rebinding with conflicts as data, Binding Presets, control
capture, the Active Device and focus capture; M20 adds Local Players (per-slot Inputs, join,
leave, device loss), haptics per Player and Input Recordings v2. M18 moves touch input into the
lazy entry `@toyart/input/touch` (`attachTouchRuntime`): Touch Layouts per Perspective with
floating or fixed sticks, Look and Swipe Zones, taps, buttons `Touch.ButtonA`–`F` and `Touch.Menu`
(hidden while unbound), Player overrides, mirroring and an editing mode; the eager package keeps
only the option types and `touchControlsVisible`. Hold-to-toggle (`toggleActions`,
`input.toggleMode`, TAE3022) and per-Axis scale cells (`axisScaleCell`, used by Target Assist).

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
  with `pressed`/`released` only in the Frame that latched them (never doubled). The recorder,
  replayer and checks load on demand (`recording/recording_loader.ts`, M22 §2.3); the input
  Plugin's load awaits them, so they are ready once `game.start()` resolves (TAE3007 before).

Units of the relative controls: `Mouse.Delta` and `Touch.Drag` are pixels per Frame (y+ = up),
`Mouse.Wheel` is notches and `Touch.Pinch` steps of 100 px (positive = zoom in). Their Tick value is
everything accumulated since the previous latch. Sticks, D-pad, key composites and `Touch.Stick`
have length <= 1; injected values are used as given.

- **Binding Contexts** (INP-06, `input.contexts`): every Action and Axis belongs to exactly one
  context (`gameplay` owns everything unclaimed; `menu` owns `menuUp/Down/Left/Right/Confirm/Back`;
  `blocked` owns nothing; `editor` (reserved, M08 §16.2) owns the 18 editor Actions with their
  default Bindings (`EDITOR_DEFAULT_BINDINGS`); Games add their own with
  `createGame({ input: { contexts } })`, TAE3011 lists every inconsistency). `push(name)` returns
  a release (any order, twice is a no-op). The highest active context that binds a control consumes
  it, per (target, control); `below: "block"` hides the contexts below, `below: "pass"` lets the
  controls it does not bind through (a world prompt that claims Space while the Player keeps
  moving). A switch releases every Action that loses its context (one `released` edge per view,
  pending edges dropped) and suppresses every held control whose targets changed until it goes up,
  so the Space that confirmed "Resume" never jumps, while W held through a pass prompt keeps moving. Pushes, releases, `releaseAll` and Binding changes throw
  TAE3017 inside Tick phases, so the routing a Tick sees is fixed for the whole Tick. Injections and
  replays ignore contexts; recordings store Action results, so they replay identically.
- **Rebinding** (INP-07, `input.bindings`): `of`, `defaults`, `contextOf`, `set`,
  `rebind(target, binding, { part, onConflict })`, `conflicts`, `allConflicts`, `reset`,
  `applyPreset`, `overrides` / `load(overrides, { preset })` (canonical Binding strings and the
  preset name for settings), `reserve`
  (engine dev keys), `glyphControl` (allocation-free Glyph lookup), `version` and `onChange`.
  Conflicts are data: the default `onConflict: "refuse"` changes nothing and returns them;
  `"swap"` hands the other target the previous Binding (same dimension only, else it falls back to
  `"unbind"`); reserved controls are never resolved. The menu safeguard keeps `menuConfirm`,
  `menuBack`, `menuUp` and `menuDown` bound on every device kind that had a Binding (TAE3016; for
  keyboard and mouse only keys count, since mouse buttons never reach a modal menu).
- **Binding Presets** (A11Y-01, `BINDING_PRESETS`): `keyboardLeftHand`, `keyboardRightHand`
  (both keep mouse look and the wheel) and `gamepadLeftHalf`; Games add presets through
  `createGame({ input: { presets } })`.
- **Binding strings**: `formatBinding` / `parseBindingString` (`"KeyK"`, `"2d:KeyI/KeyK/KeyJ/KeyL"`,
  `"1d:Minus/Equal"`), `bindingDevice`.
- **Modifier prefixes** (M08 §16.1, `bindings/shortcut.ts`): a key Binding may carry `Control+`,
  `Alt+`, `Shift+`, `Meta+` in this order (`"Control+Shift+KeyZ"`; another order is TAE3002 with
  the canonical spelling as hint). It is pressed when its key goes down with exactly those
  modifiers held (left or right; the keyboard adapter reports the chord as its own control);
  unprefixed keys keep the M05 behaviour. `matchesShortcut(event, binding)` is the exact matcher
  for DOM key events (the editor runs its shortcuts this way while Ticks are held);
  `shortcutLabel("Control+Shift+KeyZ")` gives `"Ctrl+Shift+Z"`.
- **Capture** (`input.captureNext(options)`): the next key, gamepad button (D-pad arms and left-stick
  half-axes included) or mouse button on `pointerTarget`, with `blocked` pushed while it waits.
  Modifiers resolve on keyup when pressed alone; a key pressed with modifiers held resolves the
  chord (`"Control+KeyJ"`, M08); Escape, gamepad Start, touch or pen pointers, a
  pointer elsewhere, blur, a hidden page, the signal and the timeout (real time, 8 s) cancel (an
  abort inside a Tick ends the capture at the next `input.poll`).
- **Active Device** (INP-09): `device` is the Active Device, `deviceVersion` counts its changes and
  `defaultDevice` ("touch" while the touch controls show, else "keyboardMouse") stands in while
  it is "none". Mouse motion counts only after 6 px within one Frame. Pointer use on the Overlay
  (`DeviceTargets.uiPointer`: clicks and taps in menus) switches it too. Pointer lock is requested
  only while `gameplay` is active.
- **Focus capture** (INP-13, `KeyboardScope`, `isTextEntryTarget`): inside the Game's modal layer
  only text entry owns its keys (range inputs, checkboxes and buttons stay navigable by menu
  Actions); the dev layer and every form control elsewhere keep their keys (M01); focus moving to
  such an element calls `releaseAll()`. Window blur and a hidden page set keys, mouse and touch
  buttons up and suppress gamepad controls, so no key sticks after Alt+Tab. Keys are
  `preventDefault`ed only while an active context binds them.
- **Local Players** (INP-17, INP-18, M20 §3–§4): the `localPlayers` Resource is slot 0 (the
  `input` Resource) until the lazy `@toyart/input/local` installs its driver
  (`installLocalPlayerDriver(world, { max, joining, keyboardSplit, devices })`). Each extra slot
  gets its own `InputRuntime` from slot 0's resolved options, polled and latched after slot 0.
  Devices are exclusive: a pad index, the whole keyboard (with the mouse) or one keyboard half
  (`keyboardLeftHand`/`keyboardRightHand`), touch for slot 0 only. Slot 0 alone reads `any`; when
  a second Player joins it is pinned to the device kind it used last. A face button or Start on
  an unowned pad, a `menuConfirm` key on an unheld keyboard, or Enter for the keyboard split joins
  the lowest free slot in the same `input.poll` (the joining press is suppressed in the new
  Input); an unplugged pad marks its Player `deviceLost` (neutral input) until a button on an
  unowned pad restores it. `localPlayerJoined`, `localPlayerLeft`, `localPlayerDeviceLost` and
  `localPlayerDeviceRestored` are Frame events; Tick code reads `players` and `joinTick`.
- **Haptics per Player** (M20 §6): `haptics.play(effect, { slot })` rumbles that Player's pad;
  the queue keeps the strongest request per pad per Frame; `lastPlay.slot`.
- **Input Recordings v2** (QA-20, M20 §7): the top-level streams are slot 0; `localPlayers[]` adds
  one stream per extra slot with `joinTick`, optional `leaveTick` and entry Ticks counted from
  `joinTick`. `parseInputRecording` migrates version 1 (fixture
  `src/recording/fixtures/recording_v1.input.json`). With the driver installed, slot 0's
  `startRecording`/`stopRecording` record every slot and `replay` joins each stream's slot with
  `{ kind: "none" }` at its `joinTick`.

## Must NOT

- Contain gameplay logic; Systems read Actions and Axes, never raw keys or devices.
- Draw touch controls into the canvas (on-screen controls are HTML in the Overlay's `touch` layer).
- Change routing inside a Tick phase (TAE3017), or let a held control leak across a context switch.
- Touch the DOM at module evaluation, or load device adapters' targets in headless Games
  (`devices: "none"`: only injection drives input).
- Allocate in hot paths: reads, modifiers, `input.poll`, `input.latch`, the empty haptics
  dispatch and device reports (PERF-05, `src/input_alloc_test.ts`, run by `deno task test:alloc`).
  Recording appends entries only when input changes and is not a hot path.
- Change Component data from haptics: they are a Frame side effect only.
- Import any `@toyart/*` package other than `@toyart/core`.

## Later milestones

- Done in M05: stacked Binding Contexts and runtime rebinding; the Active Device for device-aware
  Glyphs (rendered by `@toyart/ui`); persisted Bindings and haptics intensity (engine settings).
- Done in M08: modifier prefixes and the `editor` context's Actions.
- Done in M06: Account persistence of Bindings.
- Done in M18: touch layout customization (INP-15); Touch Bindings stay fixed per layout control.

## Dependencies

- `@toyart/core`
