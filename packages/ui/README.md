# @toyart/ui

The HTML/CSS game UI layer over the canvas: the Overlay with its Overlay Slots, Bound Values that
pull game state into the DOM once per Frame, Screens with Focus Groups and menu navigation, the UI
Theme, String Tables, Glyphs, dialogs, toasts, HUD widgets and the loading screen. Nothing is drawn
into the canvas, and Preact is optional.

Status: M05 (UI-01, UI-02, UI-03, UI-05 to UI-14, UI-16, with INP-08 and A11Y-06). The binding API
contract is [docs/architecture/m05-runtime-api.md §3–§14](../../docs/architecture/m05-runtime-api.md);
decisions in [ADR 0051](../../docs/adr/0051-ui-state-is-pulled-once-per-frame.md) (pull once per
Frame, the Preact adapter), [ADR 0054](../../docs/adr/0054-string-tables-and-an-icu-subset.md)
(String Tables) and [ADR 0055](../../docs/adr/0055-error-codes-for-toyart-ui.md) (TAE94xx–95xx).
M20 adds Menu Owners for local co-op and the Player Colours (INP-18, UI-18;
[m20-runtime-api.md §5, §10.1](../../docs/architecture/m20-runtime-api.md)). M22 adds the Design
Tokens, bundled fonts, the icon sprite, the Studio Theme, Screens v2 with default focus, HUD kit
v2, the dialogue box, toasts v2, UI sounds and the Pseudo-locale (UI-19 to UI-24, EDT-27, QA-23;
[m22-runtime-api.md §3–§6, §13–§15, §19](../../docs/architecture/m22-runtime-api.md); guide
[docs/ui-design.md](../../docs/ui-design.md)).

Game code imports everything from `@toyart/engine` (the ui Plugin is part of every Game; the
Resource `ui` is `game.ui`) and Preact helpers from `@toyart/engine/preact`, never from
`@toyart/ui` directly.

## Usage

A Plugin mounts a HUD counter and opens a pause Screen on Escape or gamepad Start:

```ts
import { definePlugin, hudCounter } from "@toyart/engine";
import { pauseScreen } from "./pause_screen.ts";

export const hudPlugin = definePlugin({
  name: "myHud",
  doc: "Parts counter and the pause menu.",
  setup(world) {
    const ui = world.resource("ui");
    const parts = hudCounter(ui, {
      key: "hud.parts", // "{count, plural, one {# part} other {# parts}} of {max}"
      count: (w) => w.resource("progress").collected.size,
      max: () => 11,
    });
    const unmount = ui.mount("top-right", parts.element);
    const stopPause = ui.screens.openOn("pause", pauseScreen);
    return () => {
      stopPause();
      unmount();
      parts.dispose();
    };
  },
});
```

String Tables are listed in the Project Definition (`ui: { strings: ["data.strings-en",
"data.strings-de"] }`). Without more code a Game gets the UI Theme from its Style Preset, the
default loading screen on Level loads, Glyphs that follow the Active Device, keyboard and gamepad
menu navigation, toasts and the engine's `en`/`de` strings.

| You want                        | You write                                                                    |
| ------------------------------- | ---------------------------------------------------------------------------- |
| A value from the World as text  | `ui.text(target, (world) => world.resource("progress").collected.size)`      |
| Text that follows the language  | `ui.message(target, "hud.parts", { count: (w) => …, max: () => 11 })`        |
| Static translated markup        | `data-toy-text="menu.resume"` on an element you mount                        |
| A value for your own code       | `const b = ui.bind((world) => …)`, then `b.value` / `b.watch(apply)`         |
| UI-local state (a selected tab) | `const tab = ui.cell("controls")`; selectors read `tab.value`                |
| Something on screen             | `ui.mount(slot, element)`                                                    |
| A menu                          | `defineScreen({ name, doc, mount })`, then `ui.screens.push(screen)`         |
| A choice in a menu              | `choiceStepper(ui, { labelKey, choices, value, onChange })`                  |
| A button prompt                 | `<toy-glyph action="jump">` (`label="none"` next to visible words)           |
| A notification                  | `ui.toasts.show({ key: "toast.saved", kind: "success" })`                    |
| A yes/no question               | `if (await ui.confirm({ titleKey: "quit.title" })) …`                        |
| A label over an Entity          | `ui.anchor(element, { entity, offset })` (or `{ position }` for a hit point) |
| Something read aloud            | `ui.announce(text)`                                                          |

## The Overlay

`@toyart/ui` takes over the engine's Overlay root (`div[data-toyart-overlay]`) and builds fixed
layers in z-order: `world` (Anchors) < `hud` (a 3 × 3 grid of nine slots) < `touch` (touch controls)
< `fade` (Level fade) < `modal` (Screens, dialogs, loading screen) < `toast` < `dev` (F3 panel, dev
console, Dev Tools Panel). The `toast` and `dev` layers are sized to their content, so they never
cover a menu.

The eleven **Overlay Slots** (`OVERLAY_SLOTS`) are `top-left`, `top`, `top-right`, `left`,
`center`, `right`, `bottom-left`, `bottom`, `bottom-right`, `modal` and `toast`. `ui.mount(slot,
node)` works before `start()` (queued, attached with the Overlay) and returns an unmount function;
an unknown slot throws TAE9404. The root carries `lang`, `data-toy-device` (the Active Device),
`data-toy-touch-controls` and `data-toy-reduce-motion`.

**Safe Area.** The root defines `--toy-safe-top/right/bottom/left` from `env(safe-area-inset-*)`;
the `hud`, `modal` and `toast` layers pad by `max(var(--toy-gutter), var(--toy-safe-*))`, and the
HUD keeps the touch-control area free while touch controls are shown. Both apps' `index.html` use
`<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">`; a Game
should too. Buttons are at least 44 × 44 CSS px (`--toy-touch-min`, 48 px).

## Bound Values

A **Bound Value** is a selector over the World plus its last result. The System `ui.flush`
(postRender, once per Frame, after render) evaluates every live selector, compares with `Object.is`
(or `equals`, for example `shallowEqual`) and only then runs watchers: all DOM reads first
(`ui.schedule.read`), all DOM writes second (`ui.schedule.write`, watchers), so a Frame never
interleaves layout reads and writes. A value that changes every Tick writes the DOM at most once
per Frame; an unchanged value writes nothing.

- `ui.bind(selector, options?)`, `ui.bind(query, selector, options?)` → `Bound<T>` (`value`,
  `watch(apply, { immediate })`, `dispose()`); `options.label` names it for `boundWrites`.
- `ui.cell(initial)` → `UiCell<T>` (`value`, `set`, `update`, `version`) for UI-owned state.
- Writers that bind and write in one call: `ui.text`, `ui.message`, `ui.attribute`,
  `ui.toggleClass`, `ui.styleVariable`, `ui.hidden`. They write `Text.data`, attributes, classes
  and style properties only, and only on change.
- Selectors are pure reads. A selector that throws or changes the World keeps its last value and
  logs TAE9401. UI changes the Game only through public APIs (`input`, `time`, `style`, `level`,
  `commands`, `settings`).

## Screens, Focus Groups and navigation

```ts
import { defineScreen, type UiDocument, type UiElement, type UiRuntime } from "@toyart/engine";

/** Elements come from `ui.document` (a fake one in headless tests), never the global document. */
function uiDocument(ui: UiRuntime): UiDocument {
  if (ui.document === null) throw new Error("headless tests pass createGame({ ui: { document } })");
  return ui.document;
}

/** An element with classes and the String Table key of its text. */
function textElement(document: UiDocument, tag: string, className: string, key: string): UiElement {
  const element = document.createElement(tag);
  element.setAttribute("class", className);
  element.setAttribute("data-toy-text", key);
  return element;
}

export const pauseScreen = defineScreen({
  name: "pause",
  doc: "Pause menu: resume and language.",
  holdTicks: true, // single player: Ticks stop while the menu is open
  mount(host) {
    const document = uiDocument(host.ui);
    const title = textElement(document, "h1", "toy-heading", "menu.paused");
    title.setAttribute("data-toy-screen-title", ""); // the Screen's accessible name
    const resume = textElement(document, "button", "toy-button toy-button--primary", "menu.resume");
    resume.setAttribute("type", "button");
    resume.addEventListener("click", () => host.close());
    const item = document.createElement("li");
    item.append(resume);
    const list = document.createElement("ul");
    list.setAttribute("class", "toy-list");
    list.setAttribute("role", "list");
    list.append(item);
    host.element.append(title, list);
    host.focusGroup(list); // arrows, D-pad and left stick move focus; Enter / south button clicks
  },
});
```

- **The Screen Stack** (`ui.screens`: `push`, `pop`, `replace`, `clear`, `isOpen`, `openOn`). A modal
  Screen (the default) renders `role="dialog" aria-modal="true"` over a `.toy-backdrop`, makes every
  lower layer and Screen `inert`, contains Tab, exits pointer lock, pushes its Binding Context
  (default `menu`, which releases held gameplay Actions), optionally holds Ticks, restores focus on
  pop and plays enter/leave transitions (fades with reduced motion). `push` before `start()` takes
  the context and hold at once. Screen changes inside Tick phases throw TAE9408.
- `ui.screens.openOn("pause", screen)` opens the Screen on a `pause` press (Escape, gamepad Start)
  while no modal Screen is open, also when the Player leaves pointer lock or fullscreen, and mounts a
  touch pause button for touch Players. While a bound `Touch.Menu` button of the Touch Controls
  (M18) is shown, that button opens the Screen instead and the touch pause button hides. The
  default Screens in `@toyart/engine/screens` (`installDefaultScreens`) include a pause Screen
  (`PAUSE_SCREEN`); a Game replaces it with its own Screen of the same name or builds its own pause
  Screen with `openOn`.
- `dismissible: false` makes `menuBack` do nothing (a title Screen); `onBack` in the returned view
  handles Back itself.
- Screen names are camelCase with at most one dotted prefix (`pause`, `shop.confirm`; TAE9402
  otherwise). The `engine.` namespace is the engine's own: `engine.<area>.<name>` names its built-in
  Screens, such as the M09 connection Screens `engine.net.roomFull`. The Screen root carries the
  name as `data-toy-screen`.
- **Focus Groups** (`host.focusGroup(container, { orientation, columns, wrap })`) use a roving
  tabindex. The menu Actions move focus inside a group, cross to the next or previous group at its
  edges and wrap at Screen level; holding repeats after 0.4 s, then every 0.12 s; since M22 the
  engine sets both from the Player's settings
  (`accessibility.menuRepeatDelayS`, `menuRepeatIntervalS`). `menuConfirm` clicks the focused
  item. There is no spatial navigation between arbitrary elements.
- **Default focus (M22 §13.4).** A Screen focuses its default control on push and when it becomes
  top again: `defineScreen({ defaultFocus: "<selector>" })`, else the first
  `[data-toy-default-focus]` (`menuList` marks its first item), else the selected item of the
  first Focus Group, else the first tabbable element, else the Screen root (`tabindex="-1"`,
  TAE9407). On pop the last focused control comes back while it is still connected.
- **Input device (M22 §13.4).** The Overlay root carries `data-toy-input` (`InputDevice`:
  `keyboard`, `gamepad`, `pointer`, `touch`), the device of the last input. The focus ring rules
  (`<style data-toyart-focus-ring>`) show the ring on every focused control while it is `keyboard`
  or `gamepad`, else only on `:focus-visible`.
- **Screens v2 (M22 §13).** `menuList` items take an `icon` (the button gets `toy-button--icon`,
  the label moves into `.toy-button__label`). `ensureScreensCss(ui)` mounts `SCREENS_CSS` once
  (`<style data-toyart-screens>`): the title (`toy-title`, `toy-title--live|still|none`), the
  pause dim with a `PAUSE_BLUR_PX` blur only while `data-toy-quality` is `medium` or above, and
  the settings side panel (`toy-settings--side`) with its preview card (`.toy-settings__preview`);
  below 600 CSS px they take the full width. The engine's Default Screens use them.
- **UI sounds (M22 §15.3).** `ui.sounds.on(listener)` emits `move` (focus moved by navigation),
  `confirm` (a button activated by any device), `back`, `open` (a modal Screen pushed) and `close`
  (the top modal closed); `UI_SOUND_EVENTS` lists them. The ui package never plays audio.
- **Choice Stepper** (`choiceStepper(ui, { labelKey, choices, value, onChange, wrap })`): a
  `role="slider"` item with `aria-valuetext` that `menuLeft`/`menuRight` change. Its previous and
  next buttons sit beside the slider inside `.toy-stepper` (never inside it: a slider holds no
  interactive content) and are never focus group items. Use it instead of a native `<select>` in
  Game menus, which would trap the arrow keys and open a popup gamepads cannot drive.
- **Gamepad activation.** `ui.lastActivation` is `"keyboard"`, `"gamepad"` or `"pointer"`. A
  gamepad press is never a user activation in browsers, so a click handler that needs one
  (`requestPointerLock`, `requestFullscreen`, `AudioContext.resume`, clipboard writes) fails when
  the south face button activated the button: check `ui.lastActivation === "gamepad"` and defer the
  call to the next pointer or key event.
- Accessible menus (A11Y-06): real `h1`/`h2`, `ul role="list"`, `<button type="button">`, no
  positive `tabindex`, panel backgrounds behind all text. The sandbox and demo pause menus are the
  reference implementations checked with axe.

## Local co-op: Menu Owners and Player Colours

With local co-op (M20, [contract §5 and §10.1](../../docs/architecture/m20-runtime-api.md)) each
Local Player has an Input of their own. The ui reads one **Menu Input** (`resolveUiInput`, the only
place that touches the `input` Resource) that forwards every read, at the moment it happens, to the
Input of the **Menu Owner**: the Player who owns the top Screen, or slot 0 when no Screen is open.
With one Player that is always slot 0, so nothing changes.

- `ui.screens.openOn(action, screen)` checks every joined Player's Input in slot order; the first
  Player with the `pressed` edge opens the Screen and owns it. Pointer-lock, fullscreen and blur
  exits and the touch pause button open it for slot 0.
- `ui.screens.push(screen, props, { player })` names the owner (default: the owner of the current
  top Screen, else 0); `replace` keeps the replaced Screen's owner. `ui.screens.owner`,
  `ScreenHandle.player` and `ScreenHost.player` report it, so a pause menu can show a Leave button
  for an owner other than slot 0.
- Opening a Screen pushes its Binding Context on the owner's Input and, when that context's `below`
  is `"block"`, `blocked` on every other joined Player's Input, also on Players who join while it is
  open; closing releases all of them. The loading screen blocks every joined Player.
- Glyphs inside menus follow the Menu Owner's Active Device. A HUD Glyph for one Player sets the
  `player` attribute (`<toy-glyph action="jump" player="1">`, a slot 0–3).
- **Player Colours**: `LOCAL_PLAYER_COLORS` (red, blue, green, violet for slots 0–3),
  `localPlayerColor(slot)` and `localPlayerColorVariable(slot)`. The Overlay root defines them as
  `--toy-player-1` … `--toy-player-4`; override them with a more specific rule such as
  `body [data-toyart-overlay] { --toy-player-2: … }`. They stay at least 0.08 apart in OKLab under
  protanopia, deuteranopia and tritanopia and reach 3:1 on `--toy-color-panel` of both shipped Style
  Presets; always show the Player number next to the colour.

## Widgets

- `ui.dialog({ titleKey, bodyKey, actions, cancelId })` resolves with the chosen action id;
  `ui.confirm(...)` resolves `true`/`false`. The first non-danger action is focused and is the
  default cancel.
- `ui.toasts.show({ key | text, kind, durationS })`: a queue with at most 3 visible, timers on real
  time, paused while hovered, each announced once (danger toasts assertively).
- `ui.announce(text, { assertive })` speaks through the Overlay's two persistent live regions.
- `ui.subtitles.show({ id, kind: "speech" | "sound", text, speaker?, durationS })` (M14 §14.2): at
  most 3 lines in the `bottom` slot, each `max(durationS, 1.5) + 0.5` s (loops at most 8 s unless
  `end(id)`), `Speaker: text` or `[text]`, String Table keys, announced politely.
  `configure({ size, background, speech, sounds })` sets the size class, the plate opacity and which
  kinds show (sound captions are off by default).
- `ui.soundCues.show({ id, yaw, label?, durationS })` (M14 §14.3): up to 8 arrows on an ellipse
  inset 8 % in the `hud` layer, turned with `update(id, yaw)`, faded after `max(durationS, 1)` s or
  `end(id)`; `setEnabled(false)` hides them all. Both widgets load through `import()` on their first
  `show`; `configure` and `setEnabled` only store their values until then. The engine feeds both
  from `game.audio.onCaption` and the accessibility settings (guide: `docs/audio.md`).
- `ui.speech(entity, { key | text })`: an anchored speech bubble with typewriter text.
- `ui.anchor(element, { entity | position, offset, clamp, hideBehindCamera, occluded })` follows the
  rendered (interpolated) transform of an Entity or a World Position; it writes `transform` only when
  the rounded position changes.
- HUD factories return `{ element, dispose }`: `hudCounter`, `hudHearts`, `hudBar`, `hudTimer`,
  `hudObjective`, `hudMinimap`. They take String Table keys and selectors.
- Since M22 ([contract](../../docs/architecture/m22-runtime-api.md) §14, §15): every HUD widget
  takes an `icon` (an `IconName`, shown as `<toy-icon class="toy-hud__icon">` first) and sits on a
  `.toy-hud__plate` (`--toy-hud-plate-bg`/`-fg`). Counters count up over `HUD_COUNT_UP_S` and pulse
  (`data-toy-motion`), pickups bump the icon, hearts shake on damage, bars write `--toy-hud-fill`
  on `.toy-bar__fill`; at text scale > 1.5 on a touch device widgets set
  `data-toy-compact="true"`. Motion animates `transform` and `opacity` only; reduced motion keeps a
  120 ms blink, reduced flashing (`data-toy-reduce-flashing`) none. The HUD, toast and dialogue
  rules are mounted once per area (`<style data-toyart-css="hud|toasts|dialogue">`).
- Toasts v2: a `<toy-icon class="toy-toast__icon">` per kind (`info`, `success`, `warning`,
  `danger`; `TOAST_ICONS`), a `.toy-toast__progress` line of the time left (paused with
  `data-toy-paused`) and a `.toy-toast-more` "+n" chip for queued toasts.
- `dialogBox(ui, container, { speakerKey, textKey, portrait, speakerColor, choices, choose })`:
  the dialogue box v2 the kit's dialogue Screen builds: `.toy-dialog__portrait` (the speaker's
  initial under an optional image), the `.toy-dialog__plate` on `--toy-dialog-plate-bg`, the line
  typed by `typewriter(ui, { text })` at `TYPEWRITER_CPS` (45; the whole line in an `aria-live`
  region, the typed text `aria-hidden`), then the choices. A confirm while typing shows the line.
- `ui.sounds.on(listener)`: the UI sound events `move`, `confirm`, `back`, `open`, `close`
  (`UI_SOUND_EVENTS`) of Screen navigation; the engine plays them as `feel.ui*` on the `ui` Bus.
- The default **loading screen** appears for Level loads after `start()`: shown after 200 ms, kept for
  at least 300 ms, above every Screen, with input blocked. Replace it with
  `createGame({ ui: { loadingScreen } })` or turn it off with `false`. The start-up load shows none;
  put a static splash in `index.html`. Since M22 (§13.3) the default view also shows the Level's
  display name (`LoadingProgress.levelNameKey`, `.toy-loading__level`) and one loading tip at a
  time (`.toy-loading__tip`, changed every few seconds, only between loads with reduced motion);
  the engine's Default Screens set the tips.

## Controls (M16)

Contract: [docs/architecture/m16-runtime-api.md](../../docs/architecture/m16-runtime-api.md) §17.2.
Each factory returns `{ element, dispose }`, takes String Table keys and Selectors, and calls back
on every change (no Apply step). The first control appends the controls' CSS once to the Overlay.

- `sliderControl(ui, { labelKey, min, max, step, value, format?, onChange })`: `.toy-slider` with a
  `role="slider"` `.toy-slider__control` (`aria-valuetext` from `format`), a track and fill
  (`--toy-slider-fill`) and a value read-out. Menu left/right, arrow keys, Home/End,
  PageUp/PageDown and pointer drag change it by `step`. Since M18, `disabled` (a Selector) makes it
  `aria-disabled` and ignore input, and `disabledHintKey` shows a `.toy-slider__hint` under it
  while disabled.
- `toggleControl(ui, { labelKey, value, onChange })`: a `.toy-button.toy-toggle` with
  `role="switch"` and `aria-checked`; pressing it flips it.
- `tabStrip(ui, { tabs, value, onChange })`: a `role="tablist"` `.toy-tabs` of `.toy-tab` buttons
  (`role="tab"`, `data-toy-tab`); focusing or pressing a tab selects it. Give the panel
  `role="tabpanel"` and `aria-labelledby` the tab's id.
- `menuList(ui, { items, onPress })`: a `.toy-list.toy-menu-list` of buttons with
  `data-toy-action="<id>"`; an item's `disabled` Selector disables its button.
- An element with `data-toy-capturing` (the Rebind row's keyboard-and-mouse cell while it waits
  for a mouse button) gets a dashed primary outline, so the cell to click is visible.
- Register each control's root with `host.focusGroup(...)` in a Screen. Invalid options throw TAE9410.
- The engine's Default Screens and settings Screen (`@toyart/engine/screens`) are built from these
  controls ([docs/gameplay-kit.md](../../docs/gameplay-kit.md#default-screens)).

## UI Theme

Since M22 ([m22-runtime-api.md §3](../../docs/architecture/m22-runtime-api.md)) the theme has three
Design Token tiers (`TOKEN_TIERS`). `ui.flush` writes only **primitives** (`--toy-p-*`) on the
Overlay root from the evaluated Style Vector: the preset's `ui.colors`, their `-depth` and `on-*`
variants, the derived `surface-raised`, `surface-sunken`, `text-muted`, `selection` and
`axis-x|y|z` (computed in OKLab with a guaranteed contrast), radii, border width, depth, soft
shadow and fonts. Only changed variables are written; the full list is `UI_THEME_VARIABLES`, and
`themeVariables(tokens)` computes them without a Game. **Semantic** tokens (`SEMANTIC_TOKENS`:
`--toy-color-*`, `--toy-space-1..8`, `--toy-text-xs..xxl`, `--toy-motion-*`, `--toy-focus-ring-*`)
and **component** tokens (`COMPONENT_TOKENS`: `--toy-button-bg`, `--toy-panel-bg`, …) are defined
over them in CSS (`tokensCss(scope)`); `ANIMATED_TOKENS` are registered with `@property`. Game CSS
reads semantic or component tokens, never primitives, and a Game's inline override on the Overlay
root still wins. Component CSS holds no literal colour (`tools/ui/no_literal_colors_scan_test.ts`);
`TOKEN_CONTRAST_PAIRS` are checked for every preset, high contrast and Studio variant.
`ui.theme.setSource("storybook")` pins the UI Theme to one Style Preset; `"style"` follows the world.
`ui.theme.readableFont` swaps in `--toy-font-readable`. Token defaults and contrast rules:
[principles.md §11](../../docs/art-style/principles.md#11-ui-htmlcss).

Since M18 ([docs/accessibility.md](../../docs/accessibility.md)): `ui.theme.textScale` (1–2)
writes `--toy-text-scale`, which every engine text size and row height multiplies by (use it in a
Game's own HUD CSS too); `ui.theme.highContrast` swaps the colour variables for a high-contrast set
(loaded on first use) and sets `data-toy-high-contrast="true"` on the Overlay root;
`ui.theme.colorVision` writes that mode's Player Colours as `--toy-player-1..4`. Toasts with a
`success`, `warning` or `danger` tone show a `.toy-toast__icon` (`TOAST_ICONS`). `mountTouchCss(ui)`
adds the Touch Controls rules (`.toy-touch`, `.toy-touch-stick`, `.toy-touch-knob`,
`.toy-touch-button`, `.toy-touch-zone`; per-control `--toy-touch-*` properties) to the Overlay,
loading them on demand.

Public class names (stable API): `.toy-panel`, `.toy-button` with `--primary`, `--secondary`,
`--danger`, `.toy-icon-button`, `.toy-heading`, `.toy-text`, `.toy-hud-text`, `.toy-list`,
`.toy-screen`, `.toy-backdrop`, `.toy-dialog`, `.toy-toast`, `.toy-bubble`, the HUD widget classes
(`.toy-counter`, `.toy-hearts`, `.toy-bar`, `.toy-timer`, `.toy-objective`, `.toy-minimap`),
`.toy-stepper`, `.toy-loading`, `.toy-subtitles` with `--small`, `--medium`, `--large` (custom
property `--toy-subtitle-bg-opacity`), `.toy-sound-cue`, `.toy-hint--keyboard`, `.toy-hint--gamepad`, `.toy-hint--touch`
(shown only on that device), `.toy-focus-ring` and `.toy-visually-hidden`. Every rule is scoped to
`[data-toyart-overlay]`, so nothing leaks into the host page or the editor.

The **Studio Theme** (`STUDIO_THEME`, `studioThemeCss()` of the subpath `@toyart/ui/studio`) is the
dark and light theme of the editor and dev tools under `[data-toyart-studio="dark|light"]`
(`STUDIO_SCOPE`). It is a subpath of its own so a plain production build emits neither Inter nor
JetBrains Mono: only the editor and the dev tools import it. Its shared
classes: `.tae-panel`, `.tae-surface-raised`, `.tae-surface-sunken`, `.tae-icon`,
`.tae-icon-button` (`--small`), `.tae-button` (`--primary`), `.tae-toolbar`, `.tae-separator`,
`.tae-tooltip`, `.tae-kbd`, `.tae-tabs`, `.tae-tab`, `.tae-field` (`--mono`, `--mixed`), `.tae-row`
(`__label`, `__value`), `.tae-section` (`__header`, `__body`), `.tae-muted`, `.tae-mono`.

## Fonts and icons

`ui.fonts` loads the vendored WOFF2 fonts (M22 §4): `load(roles)` adds the `@font-face` rules of
those roles (`display`, `body`, `readable`, and the Studio `ui` and `mono`, whose files are known
once `studioThemeCss()` ran) with metric-matched fallback faces, `check(role)` says whether a role is ready, and `failed` lists files that did not
load (TAE2026, logged once per file). A browser Game preloads Nunito Latin and waits for the
display and body roles at most `FONT_LOAD_WAIT_S` through the `fonts` Work Queue. `fontStack(role)`
gives a role's CSS stack; `FONT_FAMILIES` names the families. Sizes are budgeted in `limits.fonts`
of `tools/perf/budgets.json`.

Icons come from one SVG sprite (`ICON_SPRITE_URL`, names in `ICON_NAMES`): write
`<toy-icon name="check" label="Done">` (defined when the Overlay mounts, or with `defineToyIcon()`),
or call `toyIcon(document, name, { label })`. An unknown name logs TAE2027 with the nearest known
name. Icons follow `currentColor`.

## String Tables

A **String Table** is a `stringTable` Data Document per locale in the Content Folder
(`*.strings.json`, Asset ID `data.strings-<locale>`):

```json
{
  "type": "stringTable",
  "formatVersion": 1,
  "id": "data.strings-en",
  "locale": "en",
  "strings": {
    "hud.parts": "{count, plural, one {# part} other {# parts}} of {max}",
    "menu.paused": "Paused",
    "menu.resume": "Resume"
  }
}
```

- Messages use an ICU subset: `{arg}`, `{arg, number[, integer|percent]}`,
  `{arg, date, short|medium|long}`, `plural` (with `=N`, the plural categories and `#`),
  `selectordinal`, `select`, nesting and `'` quoting. As in ICU, `#` is the number only in a
  plural's own case bodies, not inside a `select` nested in one. A syntax error is TAE9501 with the offset.
- Fallback per key: the resolved locale (`de-AT`), its language (`de`), the project's
  `defaultLocale`, then the engine tables. A key missing everywhere shows the key (TAE9502; for a
  key looked up before the ui Plugin's `strings` have loaded, only once they are in and the key is
  still missing).
- `ui.localization`: `locale`, `locales`, `setLocale(locale | null)` (null follows the browser
  again), `t(key, args)`, `formatNumber`, `formatDate`. Every `Intl` call uses the resolved locale.
- `ui.localization.addTable(table)` adds a table given as data; `addEngineTable(table)` (M16) adds
  the table of an opt-in engine entry (`@toyart/engine/kit`, `@toyart/engine/screens`). It ranks
  with the engine tables, so Game tables still override its keys; the same id again replaces it.
- Declarative markup, translated now and after every locale switch: `data-toy-text`,
  `data-toy-label` (`aria-label`), `data-toy-title`, `data-toy-args='{"total": 11}'` and
  `data-toy-glyph-<arg>="<action>"` (renders that argument as a Glyph).
- `compareStringTables` reports keys and arguments that differ from the default locale (TAE9504);
  `deno task assets:check` runs it. Engine keys (`engine.*`) live in `strings/en.strings.json` and
  `strings/de.strings.json`; a Game table may override them.
- Offer language names as endonyms (`language.de` = "Deutsch" in every table) with `lang` set.
- **Pseudo-locale (M22 §19.2).** Where dev tools are allowed (dev and automation builds) `qps`
  (`PSEUDO_LOCALE`) is one of `ui.localization.locales`: every lookup returns
  `pseudoLocalize(en message)`, accented, about 40 % longer and wrapped in `⟦ ⟧`, with
  placeholders kept. Select it with `?locale=qps` or `setLocale("qps")` to find clipped text.

## Glyphs

`<toy-glyph action="jump">` shows the control bound to an Action on the Active Device and switches
in the same Frame as the device. Attributes: `action` (or `control`), `device` (force one),
`player` (follow that Local Player's Input instead of the Menu Owner's) and `label`: `full` ("Jump: Space", default), `control` ("Space", next to a visible Action name) or
`none` (decorative, next to visible words). An unbound Action shows a "?" keycap (TAE9506); on the
touch device a target without a Touch Binding hides instead, so pair such hints with a
`.toy-hint--touch` line.

Engine default Glyphs are generated in code and vendor-neutral: keycaps with layout-aware labels, a
four-dot face-button diamond with the pressed position filled, bumpers, triggers, sticks, D-pad,
center pills, mouse and touch. `ui.glyphs.gamepadStyle = "numbered"` numbers the face buttons by
position. A Game replaces any of them with a **Glyph Set**, a `glyphSet` Data Document
(`*.glyphs.json`) of structured descriptions (`key` labels, `face` positions, `shape` path data) that
is rendered with `createElementNS`, never as markup; list it as `ui: { glyphs: "data.glyphs-…" }`.
`ui.glyphs.render(control, document)` gives a detached `<svg>` for custom widgets.

## Preact binding

`@toyart/ui/preact` (for Games: **`@toyart/engine/preact`**) exports `UiProvider`, `useUi`,
`useBound`, `boundSignal` and `mountPreact`, plus a JSX type for `<toy-glyph>`. A Bound Value's
watcher sets a signal inside the flush, so components re-render at most once per Frame.

```tsx
import { mountPreact, useBound } from "@toyart/engine/preact";

function Timer() {
  const seconds = useBound((world) => Math.floor(world.resource("time").elapsed));
  return <p class="toy-panel toy-hud-text">{seconds}</p>;
}
mountPreact(game.ui, "top", <Timer />); // in a Screen: mountPreact(host.ui, host.element, <Content />)
```

A Game that never imports the subpath ships no Preact. App-local `.tsx` files need both of these in
the app's `vite.config.ts`; the first alone makes Vite's dependency scan fail on
`react/jsx-runtime`, which silently turns off pre-bundling for the whole dev server:

```ts
export default defineConfig({
  oxc: { jsx: { importSource: "preact" } },
  optimizeDeps: {
    rolldownOptions: { transform: { jsx: { importSource: "preact" } } },
    // Lazy .tsx chunks are not followed by the scan; list Preact so a cold cache never reloads.
    include: ["preact", "preact/hooks", "@preact/signals"],
  },
});
```

Exactly one copy of `preact` and `@preact/signals` may reach the page; a second copy crashes at
the first hook (`reading '__H'`). Keep both versions pinned in the import map and import Preact only
through `@toyart/engine/preact` or those pinned names.

## Headless tests

The whole package runs under `deno test` without a DOM shim. A headless Game given
`ui: { document }` (the test-only `FakeUiDocument` from `src/testing/fake_dom.ts`, which counts writes
per node) builds the full Overlay on a fake root, so Screens, Focus Groups, `inert` and localization
behave as in a browser; without a document Screens stay queued and mounts are no-ops. `step(n)`
Frames have no real time, so drive toasts, typewriter text, transitions, the loading screen and
navigation repeat with `game.advance(seconds)` or `advanceFrames` from `src/testing/ui_test_kit.ts`.

## Rules

- At most one DOM write per target per Frame, only on change; one flush per Frame, after render; all
  reads before writes.
- No `requestAnimationFrame`, `queueMicrotask`, `setTimeout`, `setInterval` or `innerHTML` under
  `src/` (the Glyph template cache is the listed exception for SVG building), and no `Intl`
  constructor without a locale (scan tests).
- No module-level mutable state except the `customElements` registration of `toy-glyph` and the
  `WeakMap` from Overlay roots to runtimes; several Games on one page keep separate UI.
- Engine widgets and built-in Screens take String Table keys only (`engine.*`), never literal
  English.
- String Tables and Glyph Sets never become markup.

## Must NOT

- Render UI into the canvas.
- Require Preact for the core API, or import Preact outside `preact/`.
- Import `@toyart/render` or `@toyart/world`: the screen projection arrives through the `UiProjector`
  seam and loading progress through `setLoadingSource`, both set by engine glue.
- Use `<dialog>.showModal()`: the top layer would cover the `dev` layer.
- Name any console vendor, product or button legend in Glyphs, String Tables or docs.
- Put a literal colour in component CSS (only the token-definition files may; M22 §3.4), read a
  primitive (`--toy-p-*`) outside the token files, or animate anything but `transform`,
  `opacity` and the `ANIMATED_TOKENS`.
- Import a font or icon npm package at runtime: the vendored files under `assets/` are the only
  source (`deno task ui:vendor`).

## Errors

TAE94xx (Overlay, Bound Values, Screens, widgets) and TAE95xx (localization, Glyphs, theme) in the
`uiErrors` catalog, plus TAE2026 (a font file failed to load) and TAE2027 (unknown icon name) since
M22; every code is documented in [docs/errors.md](../../docs/errors.md). Design system guide:
[docs/ui-design.md](../../docs/ui-design.md).

## Dependencies

- `@toyart/core`, `@toyart/input`, `@toyart/style`, `@toyart/assets`

npm: `preact` and `@preact/signals` (only under `preact/`).
