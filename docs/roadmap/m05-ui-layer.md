# M05 UI Layer

**Status:** planned · **Depends on:** [M04](m04-assets-levels-animation.md) · **Features:** 24 · [Roadmap](README.md)

## Goal

All game UI as HTML/CSS above the canvas: named Overlay Slots, framework-agnostic reactive bindings to
game state, a screen stack tied to Binding Contexts, device-aware Glyphs, runtime rebinding, localization
and themes generated from the Style Preset palettes. An optional Preact binding uses the editor's stack.

## Why now

The editor (M08), connection screens (M09), settings and menus all need the overlay, screen stack and
Binding Contexts. Doing UI before the server keeps the client usable standalone and lets the editor reuse
the same Overlay Slots and theme variables.

## Scope

| Area                | Feature IDs                              | Notes                                                                                                      |
| ------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Overlay core        | UI-01, UI-02, UI-03, UI-07, UI-16        | Overlay Slots, `bind(query, selector)` (max once per frame), Preact binding, world-anchored UI, safe areas |
| Screens and widgets | UI-05, UI-06, UI-10, UI-11, UI-12, UI-14 | HUD widgets, dialogs and speech bubbles, gamepad/keyboard navigation, screen stack, toasts, loading screen |
| Look and language   | UI-08, UI-09, UI-13                      | Localization (ICU plurals, fallback), CSS theme from palettes, `<toy-glyph>`                               |
| Input contexts      | INP-06, INP-07, INP-08, INP-09, INP-13   | Binding Context stack, rebinding with conflicts, Glyphs, active device, focus capture                      |
| Settings and a11y   | CORE-18, A11Y-01, A11Y-06                | Versioned local settings, full remapping incl. one-handed presets, semantic accessible menus               |
| Dev UI              | DEV-13, DEV-20                           | In-game console with named commands, dev tools panel (physics debug, presets, time scale)                  |

## Deliverables

- `packages/ui` (overlay, slots, bindings, screens, localization, themes) and `packages/ui/preact` binding
  (exact export path fixed here); Glyph sets as replaceable assets.
- Sandbox HUD (coin counter, hearts), pause screen, rebinding screen, dev console and dev tools panel.

## Exit criteria

- A bound counter updates the DOM at most once per frame even when its value changes every tick
  (mutation-count test).
- Esc / gamepad Start pushes the pause screen, switches to the `menu` Binding Context and releases all held
  gameplay Actions; a Playwright test navigates the whole menu with keyboard only.
- Rebinding `jump` persists across a reload; binding a key already used shows a conflict (tests).
- `<toy-glyph action="jump">` switches from a keyboard to a gamepad Glyph within one frame of gamepad input.
- `en` and `de` string tables with plurals and fallback pass unit tests; switching locale at runtime
  re-renders visible text.
- Overlay Slots respect safe-area insets at a 360 x 640 CSS px viewport; touch targets are at least 44 px.
- An axe-core (or equivalent) check of the pause menu reports no violations.

## Demo

Play the platformer course with a HUD, open the pause menu with a gamepad, rebind jump, switch the
language and the Diorama/Storybook theme, and spawn props from the dev console.

## Dependencies

M04 (data assets for string tables and Glyph sets, loading progress API). M03 palettes for theming.

## Risks / open questions

- Keep the framework-agnostic store small so the Preact binding is a thin adapter, not a second API.
- Spatial navigation between arbitrary DOM elements is fiddly; start with explicit focus groups.
- UI updates must be batched with the render loop to avoid layout thrash on mobile.

## Related ADRs

[0012](../adr/0012-html-css-ui-with-preact-editor.md), [0019](../adr/0019-action-based-input.md),
[0013](../adr/0013-one-style-system-two-presets.md)
