# 0120. Touch Layouts are data per Perspective with Player overrides in Local Settings

- Status: Accepted
- Date: 2026-12-07

## Context

Since M01 touch input had a floating stick in the left half of the canvas, a drag and pinch area
in the right half and two fixed buttons, all hardcoded. INP-10 asks for a stick (fixed or
floating), buttons and swipe zones laid out per Perspective and styled by the UI Theme; INP-15 for
Players to move, resize, fade and mirror controls and keep their layout like their Bindings;
INP-16 for touch camera and targeting. The eager bundle had less than 2 kB left under its cap.

## Decision

- **A Touch Layout is data:** a list of Touch Controls (`stick`, `button`, `lookZone`,
  `swipeZone`) with positions as fractions of the safe viewport and sizes in rem. The engine ships
  one default layout per Perspective (`DEFAULT_TOUCH_LAYOUTS`); a Game replaces a Perspective's
  layout in its Project Definition (`input.touchLayouts`).
- **Controls press Bindings, Actions stay the contract.** Buttons feed `Touch.ButtonA`–`F` and
  `Touch.Menu`, zones feed `Touch.Drag`, `Touch.Pinch`, `Touch.Tap` and `Touch.Swipe*`. A button no
  active Action is bound to is hidden, so one layout serves Games with two or five Actions.
- **Player customisation lives in Local Settings** (`input.touchLayout`: mirror, overall scale and
  opacity, per-control position, scale and opacity keyed by Perspective and control id), applied
  over the layout, saved and mirrored to the Account like Bindings.
- **The runtime is a lazy entry** (`@toyart/input/touch`), loaded only when touch controls show;
  the M01 touch code moves there. Controls are HTML in the Overlay's `touch` layer.
- **Taps pick.** A tap in a look zone picks through the renderer and emits `touchTapped`, which the
  Gameplay Kit's Interactables use for tap-to-interact.

## Consequences

Positive:

- Games get reasonable touch controls for every Perspective without code, and replace them with
  data.
- Desktop players do not download touch code.

Negative:

- Layout positions are fractions of the viewport: very wide or very tall screens can need a
  Game-specific layout.
- Six button bindings is a fixed ceiling for on-screen buttons per layout.

## Alternatives considered

- **Options on the old fixed controls** (more buttons, a size knob). Cannot express per-Perspective
  layouts or per-control customisation.
- **Touch controls as a Screen in `@toyart/ui`.** Input owns devices and Bindings; ui would have
  to depend on device internals. The CSS lives in ui, the behaviour in input.
