# @toyart/input

Device-independent, action-based input for keyboard + mouse, gamepad and touch.

Status: stub. No engine features yet; the placeholder export is `inputInfo`.

## Responsibilities

- Devices: keyboard, mouse (incl. pointer lock), gamepad via the Gamepad API (rumble where supported), touch.
- Named actions (`jump`) and axes (`move`) bound to device inputs.
- Stacked binding contexts (`gameplay`, `menu`, `editor`); the top context consumes input first.
- Runtime rebinding persisted per player.
- Device-aware glyphs so UI can show the right button for the active device.

## Must NOT

- Contain gameplay logic; systems read actions, never raw keys.
- Draw touch controls into the canvas (on-screen controls are HTML via `@toyart/ui`).

## Dependencies

- `@toyart/core`
