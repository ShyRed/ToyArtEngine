/**
 * Player Colours (UI-18, M20 contract §10.1): one colour per Local Player slot, shown on HUD
 * panels, off-screen arrows and badges, always next to the Player number so colour is never the
 * only cue. The four colours stay at least 0.08 apart in OKLab with protanopia, deuteranopia and
 * tritanopia simulated, and reach at least 3:1 against `--toy-color-panel` of both shipped Style
 * Presets (`local_player_colors_test.ts`).
 *
 * The Overlay root carries them as `--toy-player-1` … `--toy-player-4` (in `BASE_CSS`); a Game
 * overrides them with a more specific rule, such as `body [data-toyart-overlay]`. With a Colour
 * Vision Mode (M18 §13.2) the UI Theme writes the set of `LOCAL_PLAYER_COLORS_BY_VISION` for that
 * mode on the root instead (`local_player_colors_by_vision.ts`).
 *
 * @module
 */

/** One colour per slot (index = slot): red, blue, green, violet. */
export const LOCAL_PLAYER_COLORS: readonly [string, string, string, string] = /* @__PURE__ */ Object
  .freeze(
    ["#B3140A", "#3F5FA0", "#109E1E", "#BE59E4"] as const,
  );

/** The CSS custom property of a slot's colour: `--toy-player-<slot + 1>`. */
export function localPlayerColorVariable(slot: number): string {
  return `--toy-player-${checkedSlot(slot) + 1}`;
}

/** The Player Colour of `slot` (0–3); a RangeError for anything else. */
export function localPlayerColor(slot: number): string {
  return LOCAL_PLAYER_COLORS[checkedSlot(slot)];
}

/** The `--toy-player-1..4` declarations of the Overlay root rule in `BASE_CSS`. */
export function localPlayerColorDeclarations(): string {
  return LOCAL_PLAYER_COLORS.map((color, slot) => `  --toy-player-${slot + 1}: ${color};\n`)
    .join("");
}

function checkedSlot(slot: number): number {
  if (!Number.isInteger(slot) || slot < 0 || slot >= LOCAL_PLAYER_COLORS.length) {
    throw new RangeError(`Local Player slot must be 0–3, got ${String(slot)}`);
  }
  return slot;
}
