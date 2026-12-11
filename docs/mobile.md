# Mobile

How a Game built on ToyArtEngine plays on phones and tablets: Touch Controls, tap-to-interact,
Target Assist, the HUD on small screens, the start Quality, the Frame Rate Cap, Dynamic Resolution
and Adaptive Quality, platform services, and how to test on a phone. The binding API is
[the M18 contract](architecture/m18-runtime-api.md) (§6–§8, §12); ADRs 0119 and 0120 record the
design. Budgets and the reference phone class are in [performance.md](performance.md); the
accessibility settings that also apply to Touch Controls are in [accessibility.md](accessibility.md).

Mobile browsers are a secondary platform: the engine targets the `low` Quality Preset at 30 fps on
a 4 GB phone with WebGL2 only.

## Touch Controls

Touch Controls are HTML in the Overlay's `touch` layer, never drawn into the canvas. Their runtime
is the lazy entry `@toyart/input/touch`, which the engine imports only when they become visible, so
desktop Players never download it. The Game option `input.touchControls` decides when:

| `input.touchControls` | Touch Controls                                                                                                |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| `"auto"` (default)    | at start on a coarse pointer (`(pointer: coarse)`); on a fine pointer, from the first touch on the canvas     |
| `"on"`                | always                                                                                                        |
| `"off"`               | never, and no touch input at all (drag-to-look and pinch live in the Look Zone, which only exists when shown) |

### Touch Layouts per Perspective

A **Touch Layout** says where the **Touch Controls** of one Perspective sit and what they press. The
engine ships one per Perspective (`DEFAULT_TOUCH_LAYOUTS`); the layout follows the `perspective`
Resource, so a Level with another Perspective re-lays the controls.

| Perspective    | Controls                                                                                                                                  |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `sideScroller` | `move` stick (floating, horizontal only, left 45 %); buttons A, B, C; `menu`; a Swipe Zone over the right half                            |
| `topDown`      | `move` stick (floating, both axes, left 50 %); buttons A, B, C; `menu`; a Look Zone over the right half with pinch zoom and tap (no drag) |
| `full3d`       | `move` stick (floating, left 50 %); a Look Zone over the right half (drag to look, pinch zoom, tap); buttons A, B, C; `menu`              |

Buttons A (0.88, 0.80), B (0.76, 0.86) and C (0.80, 0.64) are 4.5 rem, the `menu` button
(0.95, 0.06) is 3 rem, the stick 7.5 rem. Positions are fractions of the safe viewport (inside
`--toy-safe-*`), and a stick's or button's centre is clamped so it stays inside the safe edges.

What each control feeds:

| Control                | Binding                                                                    | Default Action         |
| ---------------------- | -------------------------------------------------------------------------- | ---------------------- |
| stick                  | `Touch.Stick` (axis2)                                                      | `move`                 |
| Look Zone drag / pinch | `Touch.Drag` (axis2) / `Touch.Pinch` (axis1)                               | `look` / zoom          |
| Look Zone tap          | `Touch.Tap` (one-Frame press), plus the `touchTapped` event                | none                   |
| Swipe Zone             | `Touch.SwipeUp`, `SwipeDown`, `SwipeLeft`, `SwipeRight` (≥ 48 px in 0.3 s) | none                   |
| buttons                | `Touch.ButtonA` … `Touch.ButtonF`                                          | A `jump`, B `interact` |
| `menu` button          | `Touch.Menu`                                                               | `pause`                |

A button whose binding no Action of the active Binding Contexts uses is hidden
(`data-toy-unbound`) and comes back when a context that uses it is pushed; zones always work. So C
shows only once the Game binds an Action to it:

```ts
export const gameInputOptions: InputOptions = {
  actions: {
    throwToy: ["KeyQ", "Gamepad.North", "Touch.ButtonC"],
  },
};
```

Buttons are real `<button>` elements labelled with their Action's String Table label. A press
plays the haptics `tick` on devices with `navigator.vibrate` while `input.hapticsIntensity` is above
0. While a bound `menu` button shows, the M05 pause button is hidden (both open pause from the same
corner).

### Replacing a layout in the Project Definition

`input.touchLayouts` in the Project Definition (or `createGame({ input })`) replaces the layout of
each Perspective it names; the others keep the defaults.

```ts
import { defineProject, type TouchLayoutDefinition } from "@toyart/engine";

const sideScrollerTouch: TouchLayoutDefinition = {
  controls: [
    {
      id: "move",
      kind: "stick",
      x: 0.2,
      y: 0.75,
      stick: { mode: "fixed", axes: "horizontal" },
    },
    { id: "jump", kind: "button", x: 0.88, y: 0.8, binding: "Touch.ButtonA" },
    { id: "throw", kind: "button", x: 0.76, y: 0.66, binding: "Touch.ButtonC" },
    { id: "menu", kind: "button", x: 0.95, y: 0.06, sizeRem: 3, binding: "Touch.Menu" },
  ],
};

export const gameProject = defineProject({
  // ...
  input: { ...gameInputOptions, touchLayouts: { sideScroller: sideScrollerTouch } },
});
```

A `TouchControlDefinition` has a camelCase `id` unique in the layout, a `kind` (`stick`,
`button`, `lookZone`, `swipeZone`), `x` and `y` (centre for sticks and buttons, top-left for
zones), `width` and `height` for zones, `sizeRem` (2–12), a `binding` for buttons, `stick`
(`mode` `fixed` or `floating`, `axes` `both` or `horizontal`, a floating `region`), `look`
(`drag`, `pinch`, `tap`, each on by default) and an optional `labelKey`.

The layout is checked when the touch runtime loads, not at `createGame`. A problem (unknown kind,
duplicate id, a coordinate outside 0..1, `sizeRem` outside 2..12, a button without a binding, two
buttons with one binding, overlapping zones of the same kind) logs TAE3021 with every problem at
once, and the Game falls back to `DEFAULT_TOUCH_LAYOUTS`. Open the page with touch emulation to see
the check run.

### Player customisation (`input.touchLayout`)

Players adjust the layout for their hands; the result is the Local Settings field
`input.touchLayout` (`TouchLayoutSettings`), stored with the other settings and mirrored to the
Account:

| Field      | Meaning                                                                                               | Default |
| ---------- | ----------------------------------------------------------------------------------------------------- | ------- |
| `mirrored` | left-handed use: x → 1 − x for every control and stick region                                         | `false` |
| `scale`    | overall size 0.75–1.5 (step 0.05)                                                                     | 1       |
| `opacity`  | overall opacity 0.2–1 (step 0.05)                                                                     | 0.7     |
| `controls` | per control, keyed `"<perspective>/<controlId>"`: `{ x, y, scale, opacity }` (`TouchControlOverride`) | `{}`    |

The runtime resolves in this order: the Perspective's layout (the Project's or the default), the
per-control overrides, mirroring, then the overall scale and opacity, multiplied with the
per-control values and clamped to 0.75..1.5 and 0.2..1. A change re-lays the controls at once.

The default settings Screen (`@toyart/engine/screens`) shows the touch rows on the Controls tab
while Touch Controls are on screen: **Customise touch controls**, Mirror, Size (75–150 %) and
Opacity (20–100 %). Customise opens the touch layout Screen (`engine.menu.touchLayout`): the
controls become draggable and stop feeding input; a Choice Stepper picks the control, X and Y
sliders move it by 0.01 (for keyboard and gamepad), Scale and Opacity sliders set its size and
fade, Mirror flips the layout, Reset clears this Perspective's overrides and the overall values,
Done leaves. Every gesture end writes `game.settings.update`.

A Game can write the same field itself, for example from its own Screen:

```ts
game.settings.update({ input: { touchLayout: { mirrored: true } } });
```

The store merges `touchLayout` field by field, so this keeps `scale`, `opacity` and `controls`
(`controls` itself replaces as a whole).

### Tap-to-interact

A tap in a Look Zone (at most `input.tapSeconds`, default 0.2 s, and at most 12 px of travel)
picks under the finger through `renderer.pick` and emits `touchTapped { x, y, entity, point }`:
canvas CSS px, the picked Entity (null when nothing was hit) and the World-space hit point (absent
when nothing was hit). It also presses `Touch.Tap` for one Frame.

With the Gameplay Kit (`createKitPlugin`), a tap on an enabled Interactable, or on a child of one
up to eight `parent` links away, within its `rangeM` of slot 0's Player Character counts as
`interact` on it, whatever is focused: `interacted` is emitted as for a button press. A tap
elsewhere does nothing. Without the kit, read the event in a System that lists it in `reads`:

```ts
export const tapInfoCards = defineSystem({
  doc: "Opens the info card of a tapped Entity.",
  phase: "postTick",
  reads: ["touchTapped"],
  run(world, { events }) {
    for (const tap of events.read("touchTapped")) {
      if (tap.entity !== null) openInfoCard(world, tap.entity);
    }
  },
});
```

The default `sideScroller` layout has no Look Zone (its right half is a Swipe Zone), so it has no
tap-to-interact; add a `lookZone` with `look: { drag: false, pinch: false, tap: true }` if the Game
needs it.

## Target Assist

`game.targetAssist` helps a touch Player aim and face. It is active while the Active Device is
touch (`input.device === "touch"`) or while `alwaysOn` is true, which the Aim Assist setting
(`accessibility.aimAssist`) controls.

- **Sticky aim:** while the aim ray passes within `radiusPx` (48) of an Assist Target's screen
  point, the `look` Axis is scaled by `1 − slowdown` (0.5) from the next latch. Slot 0 only, browser
  Games only.
- **Auto-face:** when one of `autoFace.actions` is pressed with no move input, slot 0's Player
  Character turns toward the nearest Assist Target within `rangeM` (6 m) for that Tick, without
  visibly moving. The default list is empty, so auto-face does nothing until a Game names Actions.

An **Assist Target** is an Entity with the `assistTarget` Component (`weight` 0–10, default 1;
the highest weight wins before distance; 0 opts out). The Gameplay Kit's platformer enemies and
hostile NPCs (`patrol`, `stompable` or `contactDamage`) count as Assist Targets of weight 1 without
a Component; an explicit `assistTarget` wins.

```ts
const game = await createGame({
  // ...
  targetAssist: { autoFace: { actions: ["throwToy"], rangeM: 8 } },
});
game.targetAssist.configure({ stickyAim: { radiusPx: 64, slowdown: 0.4 } }); // replaces the options
const target = game.targetAssist.nearestTarget(player, 10); // Entity | null
```

Invalid values throw TAE9048. The Aim Assist setting owns `alwaysOn` (it is written on the first
Frame and on every change), so a Game that wants assist everywhere writes the setting
(`game.settings.update({ accessibility: { aimAssist: true } })`) instead of `alwaysOn`. Online, the
assist changes only the local Player's intents, which the server validates like any input.

## HUD on small screens

The HUD kit v2 widgets of `@toyart/ui` (M22 §14) adapt to phones without Game code:

- **Compact variant.** When the Player's text size is above 150 % on a coarse pointer
  (`HUD_COMPACT_TEXT_SCALE`), every HUD widget sets `data-toy-compact="true"` and shows only its
  icon and value: a counter with an icon shows the bare count instead of its message ("3" next to
  the gear icon instead of "3 parts of 11"), hearts shrink, labels hide. Give every HUD widget an
  `icon` so its compact form still says what it counts; a counter without one keeps its message.
- **Plates.** HUD text over the 3D view sits on a plate (`--toy-hud-plate-bg`) that keeps 4.5:1
  whatever the scene behind it, so it stays readable in sunlight and on small screens.
- **Safe areas.** The HUD, modal and toast layers pad by
  `max(var(--toy-gutter), var(--toy-safe-*))`, where `--toy-safe-*` are the
  `env(safe-area-inset-*)` values. Add `viewport-fit=cover` to the page's `<meta name="viewport">`
  (the templates do) so a notch or a rounded corner reports its inset; the `ui-hud-mobile` visual
  case checks that nothing of the HUD lies in an inset (QA-23).
- **Default Screens.** Below 600 CSS px width (`SCREENS_PHONE_MAX_WIDTH_PX`) the title menu and the
  settings panel take the full width, and the settings preview card collapses into a toggle.
  Every control keeps the 48 px touch minimum (`--toy-touch-min`).

## Quality on mobile

### Start Quality from the Capability Report

With `quality: "auto"` (the default) the start Quality Preset comes from the **Capability
Report** (`game.platform.capabilities`):

| Device                                             | Start Quality |
| -------------------------------------------------- | ------------- |
| coarse pointer, or `navigator.deviceMemory` ≤ 4 GB | `low`         |
| fine pointer, renderer on WebGL2                   | `medium`      |
| otherwise                                          | `high`        |

`createGame` picks with the backend it expects; once the renderer started, `start()` lowers the
level if the renderer fell back to WebGL2, but only while Adaptive Quality is still on and nothing
else chose the level. `?quality=low|medium|high|auto`, a stored setting and a fixed `quality` option
win as before.

`low` also lowers asset cost (AST-18): KTX2 textures of 512 px and more skip their top mip level,
mesh LOD is one level coarser, audio plays the lowest-bitrate playable file listed in the Asset
Manifest, Animation LOD distances are halved, and Open Worlds request render and low-detail
Streaming Rings of 2 and 4 Chunks instead of 3 and 6. Texture and audio choices are made at load
time, so a later Quality switch affects only what loads afterwards.

### Frame Rate Cap

The **Frame Rate Cap** (`game.frameRate`, setting `graphics.frameRateCap`) is `auto`, `display`,
`60` or `30`. `auto` is 30 fps on `low` with a coarse pointer, else the display rate
(`game.platform.displayHz`, measured from animation frames). The loop still runs every display
Frame but does Frame work only at the target rate.

Power saving lowers the target further: at most 30 fps while paused (a Tick hold or `time.paused`)
or visible but unfocused, and 1 fps in idle Edit Mode (wakes on input, edits or
`game.frameRate.requestFrame()`). `game.frameRate.state` reports `{ cap, targetFps, reason }`.

The Player's setting (default `auto`, Graphics tab) is applied to `game.frameRate.cap` on the first
Frame and on every change. It therefore replaces the `createGame({ frameRateCap })` option, so a
Game that wants another cap writes the setting:

```ts
game.settings.update({ graphics: { frameRateCap: "30" } });
```

### Dynamic Resolution

**Dynamic Resolution** (`renderer.dynamicResolution`, setting `graphics.dynamicResolution`, on by
default) scales the render resolution on a 0.1 grid between 0.5 and the Player's
`graphics.resolutionScale` to hold the frame budget of the current target fps: down 0.1 after two
0.5 s windows over 1.15 × the budget, up 0.1 after eight windows within 1.05 × (and GPU time within
0.7 × where timestamp queries exist), at most one change per 2 s. It never changes the style and
never rebuilds shaders. `renderer.stats.scale` shows the effective scale; the F3 line shows it as
`res`.

### Adaptive Quality

**Adaptive Quality** works while `renderer.autoQuality` is on (`quality: "auto"`) and the page is
visible. It steps the Quality Preset **down** one level (TAE2014) only when Dynamic Resolution sits
at its floor (or is off) and Frames stay over 1.25 × the budget for 3 s, at most once per level. It
steps **up** one level once per Game (TAE2020, info) when GPU timing shows headroom for 10 s; on
WebGL2 without timer queries, the usual mobile case, it never steps up.

## Platform services

`game.platform` is small and eager; its page side (fullscreen, orientation, auto-pause, memory
warnings) loads with `start()`.

- **Capability Report:** `game.platform.capabilities` (`backend`, `webgpu`, `webgl2`,
  `timestampQuery`, `audioWorklet`, `gamepad`, `touch`, `coarsePointer`, `fullscreen`,
  `orientationLock`, `deviceMemoryGb`, `hardwareConcurrency`, `reducedMotion`, `devicePixelRatio`),
  complete before the first Frame. Headless Games report false and null throughout.
- **Fullscreen:** `game.platform.fullscreen.request()`, `exit()`, `toggle()` and `active`. Call
  `request` inside a user gesture (a button press); it resolves false and logs TAE9045 when the page
  cannot go fullscreen or the browser refused. The settings Screen's Graphics tab has a Fullscreen
  row when `capabilities.fullscreen` is true.
- **Orientation:** `game.platform.orientation.current` and `lock("landscape" | "portrait")`, which
  most mobile browsers allow only in fullscreen (false and TAE9046 at info otherwise).
  `createGame({ platform: { orientation: "landscape" } })` locks it each time fullscreen is entered.
- **Auto-pause:** while the page is hidden, an offline Game (`game.room.status === "offline"`)
  holds its Ticks (hold `"platform.hidden"`) and resumes when visible. Online it holds nothing: the
  Room keeps running. `pageVisibilityChanged { visible }` is emitted either way; audio suspends on
  its own. Turn it off with `createGame({ platform: { autoPause: false } })` or
  `game.platform.autoPause = false`.
- **Memory warnings:** every 5 s the engine compares the JS heap (where the browser reports it) and
  the Asset registry's texture bytes with the budget of the device class (mobile with a coarse
  pointer: 512 MB heap, 256 MB textures) and logs TAE9050 once per kind when over.

```ts
playButton.addEventListener("click", async () => {
  if (game.platform.capabilities.coarsePointer) await game.platform.fullscreen.request();
});
```

## Testing on a phone

### Over the LAN

Run the Game on all interfaces and open the logged `LAN URL` on the phone; the details (firewall
prompts, Development versus Production) are in [deploy/lan.md](deploy/lan.md):

```sh
dotnet run --project Server -- --urls http://0.0.0.0:5000
```

- A LAN address over plain HTTP is not a secure context, so the browser offers no WebGPU and the
  renderer uses WebGL2, as on the reference phone class.
- Open the page with `?profile=1` and show the debug overlay (F3 on desktop; on a phone set
  `game.debug.overlay = true`, for example from a dev button) to read the Frame line
  `sim · render · gpu ms · res · quality`.
- For logs and the console, attach the desktop browser's remote debugging to the phone over USB.
- Check rotation, the background-and-back case (auto-pause), Text Size 200 % and the touch layout
  Screen with real fingers; emulation does not cover multi-touch well.

The manual release pass on the reference phone and iOS Safari is the checklist in
[performance.md](performance.md#manual-release-checklist).

### The mobile e2e proxy

CI cannot hold a phone, so the engine repository runs a proxy with Chromium mobile emulation: a
390 × 844 viewport at device scale 3 with `isMobile`, touch and a 4× CPU throttle.

- `mobile.e2e.ts` (CI shard `mobile`; locally `TOYART_E2E=1 TOYART_E2E_ONLY=mobile deno task e2e`)
  checks that `quality=auto` picks `low` with a frame target of 30, the `topDown` layout shows
  (stick, A, B; C hidden while unbound), stick drags move the character and A jumps, a tap emits
  `touchTapped` on a known Entity, a moved control persists across a reload, mirroring moves the
  stick to the right, and no Screen text clips at 200 %. The frame rate is logged, not asserted.
- `deno task probe:fps --mobile` (headed, on a real GPU) measures the same emulation at
  `quality=low`; `--url <game url> --mobile` probes a running Game. It passes at mean ≥ 29 fps and
  p95 ≤ 36 ms. Both are proxies: they do not replace the reference phone.

A Game Developer can reproduce the setup in the browser's device emulation (390 × 844, touch, 4×
CPU throttle) with `?quality=low`.
