# M18 implementation notes: stream I

Notes of stream I (touch input, hold-to-toggle, tap-to-interact, Target Assist and the touch
layout Screen) on places where [the M18 contract](../m18-runtime-api.md) could not be followed as
written, or left a choice open. Each names the contract section; the contract itself is unchanged.

- Implementation note (i): §12.3. `attachTouchRuntime(input, overlayLayer, options)` takes more
  options than the contract lists: `pointer` (the canvas, where the Look and Swipe Zones and the
  floating sticks listen), `follow` (the `perspective` Resource state, so the runtime re-lays
  itself on a Perspective change without engine polling), `onButtonPress` (the engine plays the
  haptics `tick` preset), `actionLabel` (accessible names of buttons from the Action's String Table
  key), and `onSelect` / `onEdit(controlId, x, y)` for editing mode. `TouchRuntime` exposes the
  resolved `layout`, `setPerspective`, `setOverrides`, `setEditing` and `detach`.
- Implementation note (i): §12.3. `touchControls: "off"` now means no touch input at all: the
  M01 canvas gestures (drag-to-look, pinch) moved into the runtime's Look Zone, which only exists
  while the runtime is loaded. With "auto" on a fine pointer the runtime loads on the first touch
  `pointerdown` on the canvas; that first touch is not replayed as a gesture.
- Implementation note (i): §12.3, §12.5. Hit-testing of zones and floating sticks uses fractions of
  the canvas rectangle, not the safe-area box the controls are laid out in; editing drags use
  fractions of the `touch` layer's rectangle. Zones ignore the scale setting (only their opacity
  applies, and only in editing mode, where they show).
- Implementation note (i): §12.3, §18. TAE3021 (invalid Touch Layout in the Project Definition) is
  checked when the lazy runtime loads, not at `createGame`, so the validator stays out of the eager
  bundle. The engine logs it and falls back to `DEFAULT_TOUCH_LAYOUTS`.
- Implementation note (i): §12.2. `Touch.Menu` is a default Binding of `pause`, so the menu button
  of every default layout does something without Game setup. `Touch.Tap` and `Touch.Swipe*` are
  one-Frame pulses: held for the Frame poll after the gesture, so a Tick in that Frame sees one
  press.
- Implementation note (i): §12.6. Character Intent has no facing field, so auto-face writes a move
  of length `AUTO_FACE_MOVE` (0.001) toward the target in the intent's camera-relative move frame
  for the one Tick the Action is pressed without move input; the Character Controller turns toward
  it without visibly moving. Only slot 0's Player Character auto-faces.
- Implementation note (i): §12.6. Sticky aim multiplies the `look` Axis by `1 - slowdown` through
  a per-Axis scale cell of the input runtime (`axisScaleCell`), set in `postTick` and applied from
  the next latch on; slot 0 only, and only in a browser Game (it needs the renderer's projection;
  headless Games never slow look).
- Implementation note (i): §12.6, §15. The Gameplay Kit's platformer enemies and hostile NPCs
  (`patrol`, `stompable` or `contactDamage`) count as Assist Targets of weight 1 through cached
  queries instead of getting an `assistTarget` Component added at runtime, so Level documents and
  replication stay unchanged. An explicit `assistTarget` wins; weight 0 opts an Entity out.
- Implementation note (i): §12.6. `touchTapped.point` is optional (Seed note); `entity` is the
  picked Entity itself. The Gameplay Kit walks up to eight `parent` links to find the Interactable,
  so a tap on a child mesh interacts with its Interactable.
- Implementation note (i): §12.4. Keyboard and gamepad move the selected control with X and Y
  sliders (0.01 per step) in the Screen's panel rather than with arrow keys on the control itself;
  the arrow keys of the focused slider do the moving. A Choice Stepper picks the selected control;
  dragging a control also selects it. The Screen is not modal and sits in the `center` slot so the
  controls below stay draggable. It is a default Screen (`DefaultScreenName` gains
  `engine.menu.touchLayout`, always installed); the "Customise touch controls" row of the Controls
  tab that opens it is stream A's (§14).
- Implementation note (i): §3, §12.4. The settings store merges the `input` section shallowly, so a
  patch of `input.touchLayout` must carry the whole `TouchLayoutSettings` object (a partial one
  fails validation with TAE9013). The touch layout Screen always writes the whole object; the
  `DeepPartial` type of `settings.update` suggests otherwise.
- Implementation note (i): §13.6. Hold-to-toggle flips a Toggle Action on each device press while
  `input.toggleMode` is on; injection (`press`) is unaffected. Turning the mode off returns each
  Toggle Action to its physical held state; `releaseAll` and losing routing release it.
