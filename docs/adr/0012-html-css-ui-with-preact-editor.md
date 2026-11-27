# 0012. All UI in HTML/CSS; editor built with Preact + signals

- Status: Accepted
- Date: 2026-11-27

## Context

Games need HUDs, menus, dialogs and touch controls; the editor needs inspectors, trees and asset
browsers. Canvas-rendered UI must reimplement text layout, accessibility, input fields and styling.

## Decision

- **All UI is HTML/CSS** in the **Overlay** above the canvas. Nothing UI-related is rendered into WebGL/WebGPU.
- `@toyart/ui` is **framework-agnostic**: named **Overlay Slots** (for example `top-left`, `top-right`,
  `bottom`, `center`, `modal`) accept any DOM node, and small reactive bindings connect DOM to game state.
- The **editor** (`@toyart/editor`) is built with **Preact** and **@preact/signals**.
- An optional Preact binding (`@toyart/ui/preact` subpath export) lets game UIs use Preact components.
- Style Presets provide CSS custom properties (fonts, colors, corner radii) so UI matches the art style.

## Consequences

Positive:

- Accessibility, text input, IME, responsive layout and CSS animation come free.
- Games can use any UI framework, or none.
- Preact is ~4 kB and its signals map well onto reactive game-state bindings.

Negative:

- DOM and canvas are composited separately; UI cannot be lit or post-processed with the 3D scene.
  In-world labels use DOM elements positioned from projected coordinates.
- Many DOM updates per frame can be costly; bindings must update only on change.

## Alternatives considered

- **Canvas/WebGL immediate-mode UI.** Full visual integration, but poor text and accessibility, lots of code.
- **React.** Larger bundle; Preact is API-compatible enough and smaller.
- **Lit / Web Components.** Good encapsulation, but more ceremony for an app-sized editor.
- **Vanilla DOM for the editor.** No dependency, but an editor-sized UI becomes hard to read.
