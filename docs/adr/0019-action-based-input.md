# 0019. Action-based input with stacked Binding Contexts

- Status: Accepted
- Date: 2026-11-27

## Context

Players use keyboard+mouse, gamepads and touch (desktop browsers primary, mobile browsers secondary).
Gameplay code that reads raw keys breaks on other devices and cannot be rebound. The editor and menus
need different controls than gameplay.

## Decision

- Gameplay reads named **Actions** (`jump`, `interact`) and **Axes** (`move` 2D, `look` 2D, `zoom` 1D),
  never raw devices.
- **Bindings** map physical controls (keys, mouse, Gamepad API buttons/sticks, touch zones and virtual
  sticks) to Actions/Axes.
- **Binding Contexts** (`gameplay`, `menu`, `editor`, plus game-defined ones) form a stack; the topmost
  context that binds an input consumes it.
- **Runtime rebinding** is persisted per Player (locally, and on the server for Accounts).
- **Glyphs** are device-aware: UI prompts show the icon for the device the Player last used.
- Gamepad **rumble** is used where the browser supports it. Mobile gets on-screen touch controls and the
  `low` Quality Preset by default.

## Consequences

Positive:

- Device-independent gameplay code; rebinding and accessibility for free.
- The editor cannot steal or leak gameplay input (it is a separate context).

Negative:

- Slightly more setup than reading keys directly (actions must be declared).
- Browser gamepad support and rumble vary; Safari is the most limited.

## Alternatives considered

- **Raw device polling in gameplay code.** Simplest, but no rebinding or device switching.
- **A single global action map without contexts.** Conflicts between menu, editor and gameplay bindings.
