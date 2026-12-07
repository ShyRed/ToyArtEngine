# M18 implementation notes: stream A

Notes of stream A (accessibility, UI, settings) on places where
[the M18 contract](../m18-runtime-api.md) could not be followed as written or left a choice open.
Each names the contract section; the contract itself is unchanged.

- Implementation note (a): §13.2, §2.3. The `colorVision.<mode>` Style Layers are not registered
  eagerly in every Style registry: their hexes would sit in the eager bundle. The
  `accessibility.colorVision` applier loads `color_vision_layer_push.ts` with `import()` the first
  time a Player picks a mode other than "off" and registers the three layers then
  (`registerColorVisionLayers`, idempotent). A Game can register them itself with the same call;
  the layer ids are in `ACCESSIBILITY_LAYERS` either way. `game.settings.settled()` (internal)
  resolves when the lazy layer is in place.
- Implementation note (a): §13.2. The ΔE rule is applied in groups, not across all fourteen
  Signal Slots: palette signal slots pairwise and against the ground slots, UI colours pairwise
  only (they never sit on the ground), Player Colours pairwise per mode. A UI colour pair such as
  `primary` and the `hero-primary` palette slot never meet on screen and are not compared. The
  check runs over the preset's own palette (and, for a mode, the mode's layer applied over it).
  Issues carry the item kind `"colorVision"` and messages `TAE4014 (<mode>): …`.
- Implementation note (a): §13.2, §13.3, §13.5. New public exports the contract did not list:
  from `@toyart/style` `SIGNAL_PALETTE_SLOTS`, `SIGNAL_UI_COLORS`, `SIGNAL_PLAYER_COLORS`,
  `SIGNAL_SLOTS`, `GROUND_SLOTS`, `COLOR_VISION_LAYERS`, `COLOR_VISION_LAYER_PRIORITY`,
  `colorVisionLayerId`, `registerColorVisionLayers`, `colorVisionProblems`,
  `assertColorVisionSafe`, `colorVisionError`, `SimulatedColorVision`; from `@toyart/ui`
  `UI_TEXT_SCALE_MIN/MAX`, `mountTouchCss` and `TOAST_ICONS`; `UiTheme` gains `textScale`,
  `highContrast` and `colorVision` (the Player Colour set). The High Contrast variant
  (`high_contrast.ts`), the per-mode Player Colours (`LOCAL_PLAYER_COLORS_BY_VISION`) and the
  touch rules (`TOUCH_CSS`) are deliberately not exported from `mod.ts`: a static re-export put
  them into a shared chunk the eager bundle preloads. The theme and `mountTouchCss` load them with
  `import()`; `mountTouchCss` adds the `<style>` at once and fills it when the rules arrive.
- Implementation note (a): §13.6, §3. `input.toggleMode` belongs to stream I. The
  `accessibility.holdToToggle` applier writes it only when the input runtime has the member
  (`"toggleMode" in input`), so the two streams merge in any order.
- Implementation note (a): §3, §12. The touch runtime is lazy (stream I) and not a member the
  settings store can reach at attach. `SettingsTarget` gains an optional
  `touch: { setOverrides(settings: TouchLayoutSettings) }`; the `input.touchLayout` applier calls
  it on attach and on every change. The integrator wires it in `attachGameServices` to the touch
  glue once it is loaded (the glue should read `game.settings.value.input.touchLayout` when it
  loads, as the applier may have run before).
- Implementation note (a): §3. `aimAssist` (`game.targetAssist`), `frameRateCap`
  (`game.frameRate`) and the Room status for `gameSpeed` live on the Game handle, which exists
  only after the settings store attached. They go through a `gameLink` Resource that `createGame`
  fills after building the handle (one edit in `create_game.ts`); a field applied before the link
  waits and is applied by the per-Frame `sync()` of the store on the first Frame after it. Once
  linked, the Game Speed applier re-applies on every Room status change (1 in a Room).
- Implementation note (a): §13.6. "Player-input controllers" for Jump Assist are Character
  Controllers whose Entity has a `playerInput` Component; every other controller (NPCs, Remote
  Copies) keeps the default assists.
- Implementation note (a): §13.3. Panels are `max-width: min(calc(32rem * var(--toy-text-scale)),
  40rem, 100%)` instead of `min(100%, 40rem)`: at Text Scale 1 the default Screens keep their M16
  width (no visual baseline moves), and they widen up to 40 rem as the text grows.
- Implementation note (a): §13.2, §13.5. A UI Theme pinned to a source other than "style" keeps
  its own colours; Colour Vision changes the Style's UI colours (through the layer) and the Player
  Colours (through `ui.theme.colorVision`), and High Contrast applies over any source.
- Implementation note (a): §14. Game Speed online is shown disabled (`aria-disabled`, input
  ignored) with the hint `engine.settings.gameSpeed.onlineHint` underneath: `sliderControl` gains
  the options `disabled` and `disabledHintKey`. The Fullscreen row writes no setting: it calls
  `platform.fullscreen.request()` / `exit()` (the press is the user gesture) and shows
  `fullscreen.active`; `DefaultScreensHost` gains an optional `platform`.
- Implementation note (a): §14, §12.4. "Customise touch controls" opens the Screen registered as
  `engine.menu.touchLayout` in the default Screens' table (stream I adds it); without one the row
  is left out. The touch rows show while the Overlay's `touch` layer has children.
- Implementation note (a): §18. TAE9049 (Game Speed ignored in a Room) is logged at `info` by the
  applier, once per change of the setting while online, as the seed note on info-level codes says.
