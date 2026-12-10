# Upgrading to M22: UI and Showcase Polish

From: 0.1.0-preview.1 (M21 and earlier). Release page: [0.1.0](0.1.0.md). Changelog:
[Unreleased](../../CHANGELOG.md). Contract: [m22-runtime-api.md](../architecture/m22-runtime-api.md)
§3, §6, §7, §12, §13 and §15; decisions: ADRs
[0137](../adr/0137-three-token-tiers-two-theme-sources.md) (token tiers),
[0138](../adr/0138-bundled-variable-fonts.md) (fonts) and
[0140](../adr/0140-docking-workspace-and-tool-dock.md) (workspace and Tool Dock). The design system
itself is described in [docs/ui-design.md](../ui-design.md).

M22 restyles every engine Screen, HUD widget, dialogue box and toast on Design Tokens, bundles the
fonts and icons, turns the editor into a docking workspace and moves the dev tools into panels.
Most Games need no code change. Look at each section below if your Game styles the engine's
Screens, reads theme variables, builds Local Settings or Style Presets by hand, or relies on the
F3 overlay.

## Breaking changes

### The theme writer writes primitives; `--toy-color-*` still work

The Game's UI Theme now has three token tiers. `ui.flush` writes only the **primitive** tier
(`--toy-p-*`) inline on the Overlay root; the **semantic** tokens you know (`--toy-color-panel`,
`--toy-color-primary`, `--toy-radius-m`, `--toy-font-body`, …) are defined in CSS as `var()` of
those primitives, and new **component** tokens (`--toy-button-bg`, `--toy-panel-bg`, …) are
defined over the semantic ones.

What keeps working: reading `var(--toy-color-*)` in Game CSS, and setting a semantic token inline
on the Overlay root to override the Style Preset.

What to change:

- **Reading a value in code.** The semantic tokens are no longer in the root's inline style. Read
  the computed value instead.

  Before:

  ```ts
  const primary = overlayRoot.style.getPropertyValue("--toy-color-primary");
  ```

  After:

  ```ts
  const primary = getComputedStyle(overlayRoot).getPropertyValue("--toy-color-primary").trim();
  ```

- **`UI_THEME_VARIABLES` and `themeVariables(tokens)`** are keyed by the primitive names
  (`--toy-p-panel`, `--toy-p-on-danger`, …) instead of `--toy-color-*`. The derived
  `--toy-glyph-bg` and `--toy-glyph-accent` are no longer written by the writer; they are semantic
  tokens over `panel` and `primary`.
- **Overriding one widget.** Component tokens resolve where they are defined (the Overlay root),
  so setting `--toy-color-panel` on a subtree no longer recolours `.toy-panel` inside it. Set the
  component token instead:

  Before:

  ```css
  .my-shop {
    --toy-color-panel: #fff3d6;
  }
  ```

  After:

  ```css
  .my-shop {
    --toy-panel-bg: var(--toy-color-surface-raised);
  }
  ```

- **No literal colours in Game UI.** Nothing breaks at runtime, but the engine's lint and the
  contrast test assume tokens; see [ui-design.md](../ui-design.md#writing-game-css).

### Default Screens v2: DOM and CSS

The class names of M16 stay (`toy-panel`, `toy-heading`, `toy-button`, `toy-list`,
`toy-tab-strip`, …); M22 adds structure and classes. Selectors and tests that depend on the exact
markup need these updates:

| Where                            | Change                                                                                                                                                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Menu lists                       | An item with an `icon` (every default menu item) renders `<toy-icon>` plus `<span class="toy-button__label" data-toy-text="…">`; `data-toy-text` moved from the button to the span; the button gets `toy-button--icon`. The first item has `data-toy-default-focus` |
| Main menu                        | The Screen root gets `toy-title toy-title--live\|still\|none`; the menu sits on a gradient plate over the left 40 % and the start Level shows behind it                                                                                                             |
| Pause                            | The Screen root gets `toy-pause`; the world dims through `--toy-color-backdrop` and blurs at `medium` Quality and above (`data-toy-quality` on the Overlay root)                                                                                                    |
| Settings                         | The Screen root gets `toy-settings toy-settings--side` and its first child is the preview card `.toy-settings__preview` (`__preview-toggle`, `__preview-body`, …) before the tab panel                                                                              |
| Loading                          | The default view adds `.toy-loading__level` (the Level's display name) after the heading and `.toy-loading__tip` (icon, label, `.toy-loading__tip-text`) at the end; both are `hidden` while empty                                                                  |
| Dialogue (`engine.kit.dialogue`) | The root gets `toy-dialog--v2`; the speaker heading gets `toy-dialog__plate`; the line is a `.toy-dialog__line` element (was `p.toy-text`) that types, and the choices list appears once the line is shown in full; an optional `.toy-dialog__portrait` frame       |
| Toasts                           | Every kind (including the new `info`) shows `<toy-icon class="toy-toast__icon">` (was a text glyph for toned toasts only); at most three show, with a `.toy-toast-more` "+n" chip and a `.toy-toast__progress` line                                                 |
| HUD widgets                      | Text sits on a `.toy-hud__plate`; an `icon` option adds `<toy-icon class="toy-hud__icon">`; widgets set `data-toy-compact="true"` at a text size above 150 % on a touch device                                                                                      |
| Style sheets                     | HUD, toast and dialogue rules moved out of `BASE_CSS` into `<style data-toyart-css="hud\|toasts\|dialogue">`, added by the first widget of that area; the Screens rules are `<style data-toyart-screens>`                                                           |
| Focus ring                       | Reads `--toy-focus-ring-width` and `--toy-focus-ring-color`; while `data-toy-input` on the Overlay root is `keyboard` or `gamepad`, every focused control shows it, not only `:focus-visible`                                                                       |
| Display text                     | Headings, buttons and HUD numbers use weight 800 of the bundled Nunito                                                                                                                                                                                              |

Screens also focus a default control on push and on pop (`ScreenDefinition.defaultFocus`, else the
first `[data-toy-default-focus]`, else the first focusable). A Game Screen that focused a control
itself in `mount` keeps working; it can drop that code and set `defaultFocus` instead.

Typing in the dialogue box means a test that clicks a choice right after the Screen opens must
first confirm once (`menuConfirm` shows the whole line) or step past the line; reduced motion shows
the line at once.

### Local Settings v5: menu repeat delay and interval

Local Settings move to `formatVersion` 5: `accessibility` gains `menuRepeatDelayS` (0.25–1,
default 0.4) and `menuRepeatIntervalS` (0.06–0.3, default 0.12), shown on the Accessibility tab.
Stored v4 documents migrate on load (`settingsV4ToV5`). Change Game code and fixtures that write a
whole settings document by hand, or assert `formatVersion: 4`, to version 5 with the two fields.
`NAV_REPEAT_DELAY_S` and `NAV_REPEAT_INTERVAL_S` are now only the defaults; the menu repeat reads
the settings.

### Style Preset v4: UI sound roles and bundled font stacks

Style Presets move to `version` 4: the Audio Feel roles gain `uiMove`, `uiBack`, `uiOpen` and
`uiClose`, which the engine plays for menu navigation on the `ui` Bus. The migration adds them with
the engine defaults (`sfx.uiTick`, `sfx.plasticClick`, `sfx.pop`, `sfx.whoosh`) and keeps roles a
preset already has. Code with an exhaustive `Record<SfxRole, …>` needs the four new keys.

The shipped presets now name the bundled font in `ui.fontDisplay` and `ui.fontBody`. The migration
does **not** change a Game's own fonts: a preset that still names `"Fredoka", "Baloo 2"` falls
back to `system-ui`, because those fonts are not bundled. Use the bundled stack, or self-host your
font and keep its name:

Before:

```json
"fontDisplay": "\"Fredoka\", \"Baloo 2\", system-ui, sans-serif",
"fontBody": "\"Nunito\", system-ui, sans-serif"
```

After:

```json
"fontDisplay": "\"Nunito\", \"Nunito Fallback\", system-ui, sans-serif",
"fontBody": "\"Nunito\", \"Nunito Fallback\", system-ui, sans-serif"
```

`--toy-font-readable` (the readable-font setting) changes from an installed Atkinson Hyperlegible to
the bundled Atkinson Hyperlegible Next.

### The editor layout key becomes a per-Project Workspace State

The M08 editor kept its dock sizes, collapsed docks and hidden panels in
`localStorage["toyart.editor.layout"]` for every Game on the origin. M22 stores a **Workspace
State** document per Project in `localStorage["toyart.<project>.editor.workspace"]` (`<project>`
is the Project Definition's `name`, `default` without one): the active Workspace Layout, the
arrangement of each layout, the Studio Theme, collapsed inspector sections and the asset browser
view. The first editor start moves the old value into the `level` layout and deletes the old key.
Nothing to change in code; tooling or tests that read or seed `toyart.editor.layout` must use the
new key and format (`WorkspaceState`, `formatVersion` 1).

A Game with its own fake `EditorHost` (for tests) adds the new required members `toolPanels`
(`[]`) and `status`.

### The F3 overlay is the profiler panel, closed by default; new hotkeys

The compact top-right debug overlay is gone. Its rows are the **profiler** panel, one of four
engine tool panels in dev and automation builds:

| Key       | Panel     | Before M22                        |
| --------- | --------- | --------------------------------- |
| F2        | Dev Tools | F2 (the floating Dev Tools Panel) |
| Shift+F2  | Network   | a section of the Dev Tools Panel  |
| F3        | Profiler  | F3 (the overlay)                  |
| Backquote | Console   | Backquote                         |

Outside Edit Mode they open in the **Tool Dock** on the right of the page; in Edit Mode they dock in
the editor, where F2 now opens the Dev Tools instead of renaming (use the palette's "Rename…").

- `game.debug.overlay` now means "the profiler tab is open" and **starts `false`**, also with
  `debug` on. Code or e2e tests that read the overlay's elements (for example
  `[data-toyart-overlay-backend]`) press F3 or set `game.debug.overlay = true` first.
- In production builds there is no profiler panel: setting `game.debug.overlay` is only
  remembered and F3 shows nothing (before M22 a production build with `debug` on loaded the
  overlay rows).
- The Tool Dock keeps its open panels, active tab and width in
  `localStorage["toyart.<project>.tooldock"]` (`<project>` is the Project Definition's `name`,
  `game` without one). A stored Tool Dock with the profiler tab reopens it on the next load; clear
  the key to start closed.

## Data migrations

All automatic: Local Settings v4 → v5 on load, Style Preset v3 → v4 on load (run
`deno task assets:import --migrate` to store your presets as v4), and the editor's
`toyart.editor.layout` → Workspace State on the first editor start. The IndexedDB Generation Cache
`toyart-generation` goes from version 2 to 3 once (new `portrait` and `thumbnail` stores).

## Codemods

None. `deno task check` in `client/` reports the renamed theme variable keys and the new required
members; search your CSS and tests for the selectors in the table above.
