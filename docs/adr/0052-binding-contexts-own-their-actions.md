# 0052. Binding Contexts own their Actions

- Status: Accepted
- Date: 2026-11-29
- Supersedes: only the Binding Context and Glyph rules of
  [ADR 0019](0019-action-based-input.md) ("the topmost context that binds an input consumes it";
  "the icon for the device the Player last used"), which this ADR makes precise. Actions, Axes,
  Bindings, rebinding persistence and haptics stand as decided there.

## Context

ADR 0019 introduced stacked Binding Contexts (`gameplay`, `menu`, `editor`) without saying what a
context contains or what happens to input that is held while the stack changes. M05 brings the
first users: a pause menu opened with Escape or gamepad Start must release held gameplay Actions,
the Space that confirms "Resume" must not make the Player Character jump, and Input Recordings must
replay exactly with and without menus. Rebinding (INP-07, A11Y-01) needs a conflict scope, and
Glyphs (INP-08) must work for keyboard, gamepad and touch without naming any console vendor, since
the repository is public and its rules forbid vendor trade dress.

## Decision

- **Contexts group Actions; Bindings stay on the Action.** Every Action and Axis belongs to exactly
  one Binding Context (TAE3011 otherwise). Built-in contexts: `gameplay` (the bottom; owns
  everything no other context lists), `menu` (the six engine menu Actions `menuUp`, `menuDown`,
  `menuLeft`, `menuRight`, `menuConfirm`, `menuBack`; `below: "block"`), `blocked` (owns nothing,
  blocks everything: dev console, Binding capture, loading screen) and the reserved `editor` (M08).
  Games add contexts in `createGame({ input: { contexts } })`. `pause` (Escape, gamepad Start) is a
  new engine default in `gameplay`.
- **Routing.** `input.contexts.push(name)` returns a release function; releases may happen in any
  order. The topmost active context that binds a control consumes it, recorded per (Action,
  control), so a claimed control never reaches a lower Action through another Binding.
  `below: "block"` hides every lower context; `below: "pass"` lets the controls it does not bind
  through (the pattern for a world prompt that claims Space while movement stays live).
- **Release and suppress on every switch.** A switch gives every Action that loses its context one
  `released` edge (through slot liveness and cursor sync of the Frame and Tick views) and suppresses
  every control still physically down until it goes up. So nothing leaks across a menu, and Input
  Recordings, which store Action results and never contexts, replay unchanged.
- **No routing change inside a Tick.** Context pushes and releases, `releaseAll` and every Binding
  change throw TAE3017 inside `preTick`, `tick` and `postTick`, so the routing every Tick sees is
  fixed for the whole Tick. Screens (`ui.screens`) push their context (default `menu`) from
  frame-phase code; Screen changes inside a Tick throw TAE9408.
- **Conflicts are data.** `input.bindings.rebind(target, binding, { part, onConflict })` returns
  `BindingConflict[]` (same control on another target of the same context, or an engine-reserved
  control) and with the default `onConflict: "refuse"` changes nothing; `"swap"` and `"unbind"`
  resolve. A **menu safeguard** refuses any change that would leave `menuConfirm`, `menuBack`,
  `menuUp` or `menuDown` without a Binding on a device kind that had one. **Binding Presets**
  (`default`, `keyboardLeftHand`, `keyboardRightHand`, `gamepadLeftHalf`) are named, conflict-free
  sets of Bindings.
- **Canonical Binding strings.** Every Binding has one string form (`formatBinding`,
  `parseBindingString`): control ids as they are, composites as `"2d:KeyI/KeyK/KeyJ/KeyL"` and
  `"1d:Minus/Equal"`. Local Settings and the Automation API store these strings.
- **Glyphs in two steps, vendor-neutral.** Input answers which control a target uses on a device
  (`input.bindings.glyphControl(target, device)`); ui answers how it looks. The device is the
  **Active Device**: the Frame-current `input.device` (with `input.deviceVersion`, and
  `input.defaultDevice` while no device was used); Tick code keeps reading the Tick Device. Engine
  default Glyphs are generated in code by position (keycaps with labels, a four-dot face-button
  diamond with the pressed position filled, bumpers, triggers, sticks, D-pad, center pills, mouse,
  touch), with a numbered face-button style as a Player setting. No vendor letter, shape, colour
  scheme or name exists in code or data, and `Gamepad.id` is never read to pick a set. **Glyph
  Sets** are replaceable `glyphSet` Data Documents holding structured descriptions (keycap labels,
  face positions, path data), rendered with `createElementNS`, never as markup.

## Consequences

Positive:

- A pause menu cannot leak a held jump into gameplay or a confirming Space into a jump, and Input
  Recordings replay identically with and without menus.
- Rebinding UIs show conflicts and let the Player choose; no Player can lock themselves out of
  menus on any device.
- One Binding string form serves settings, automation and agents.
- Glyphs switch with the device in the same Frame, are safe to ship in a public repository, and
  Games can replace them with their own art without code.

Negative:

- Every Action must be assigned to one context; a Game that wants the same control in two contexts
  defines two Actions.
- Players of a specific controller see position-based or numbered face buttons, not the printed
  legends, unless the Game ships its own Glyph Set.
- Context and Binding changes are refused inside Tick phases; Tick code that wants a menu sets a
  Resource flag and lets a frame-phase System or `openOn` open it.

## Alternatives considered

- **Per-context Binding lists (`contexts.<name>.bindings`).** Doubles the M01 data model, puts
  `pause` in two contexts and makes settings overrides per context.
- **Releasing held Actions without suppressing held controls.** The key that confirmed a menu item
  would drive the gameplay Action again on the next Frame.
- **Conflicts as exceptions.** A rebinding UI would need try/catch for the normal case and could
  not list every conflict at once.
- **Vendor-specific face-button sets chosen by `Gamepad.id`.** Trade dress and vendor names in a
  public repository; position-based and numbered Glyphs plus Glyph Sets cover the need.
- **SVG markup strings in Glyph Set documents.** Parsing document data as markup is an injection
  risk; structured path data only.
