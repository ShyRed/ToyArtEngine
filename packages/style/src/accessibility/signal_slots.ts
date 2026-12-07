/**
 * Signal Slots (A11Y-02; M18 contract §13.2, ADR 0121): the colours that carry a gameplay or UI
 * meaning, and the only colours a Colour Vision Mode changes. Every Signal Slot also has a second
 * cue that is not colour (I5); `docs/accessibility.md` lists them, and `signal_cues_test.ts` keeps
 * that list in sync with {@link SIGNAL_SLOTS}.
 *
 * @module
 */

/** Palette slots that carry a gameplay signal (the Player, pickups, danger). */
export const SIGNAL_PALETTE_SLOTS = /* @__PURE__ */ Object.freeze(
  ["hero-primary", "hero-accent", "collectible", "hazard", "hazard-stripe"] as const,
);

/** UI Theme colours that carry a status or an emphasis (`--toy-color-<key>`). */
export const SIGNAL_UI_COLORS = /* @__PURE__ */ Object.freeze(
  ["success", "warning", "danger", "primary", "secondary"] as const,
);

/** The Player Colours of Local Players 1–4 (`--toy-player-1..4`, M20 §10.1). */
export const SIGNAL_PLAYER_COLORS = /* @__PURE__ */ Object.freeze(
  ["player-1", "player-2", "player-3", "player-4"] as const,
);

/** One palette Signal Slot. */
export type SignalPaletteSlot = typeof SIGNAL_PALETTE_SLOTS[number];
/** One UI Signal Slot. */
export type SignalUiColor = typeof SIGNAL_UI_COLORS[number];
/** One Player Colour Signal Slot. */
export type SignalPlayerColor = typeof SIGNAL_PLAYER_COLORS[number];
/** Any Signal Slot. */
export type SignalSlot = SignalPaletteSlot | SignalUiColor | SignalPlayerColor;

/** Every Signal Slot: palette slots, then UI colours, then Player Colours. */
export const SIGNAL_SLOTS: readonly SignalSlot[] = /* @__PURE__ */ Object.freeze([
  ...SIGNAL_PALETTE_SLOTS,
  ...SIGNAL_UI_COLORS,
  ...SIGNAL_PLAYER_COLORS,
]);

/**
 * The ground slots a palette Signal Slot must stand out from: what is under the Player in the
 * shipped presets. A preset without one of them skips it.
 */
export const GROUND_SLOTS = /* @__PURE__ */ Object.freeze(
  ["felt-grass", "wood", "sand-path", "cream", "soil"] as const,
);
