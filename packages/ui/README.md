# @toyart/ui

Framework-agnostic HTML/CSS overlay layer for game UI.

Status: stub. No engine features yet; the placeholder export is `uiInfo`.

## Responsibilities

- Overlay root on top of the canvas with named slots (for example `hud-top`, `hud-bottom`, `center`, `modal`).
- Mount any DOM node into a slot; reactive bindings from game state to DOM.
- On-screen touch controls.
- An optional Preact binding (subpath export, added later) so game UIs can use Preact components.

## Must NOT

- Render UI into the canvas.
- Require Preact for the core API.

## Dependencies

- `@toyart/core`

npm: `preact (optional binding only)`, `@preact/signals (optional binding only)`.
