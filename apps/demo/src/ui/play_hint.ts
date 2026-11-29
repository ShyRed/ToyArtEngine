/**
 * The controls hint at the bottom of the screen for the first seconds of play:
 * "<move Glyph> Move  <dash Glyph> Dash" on the top-down Tabletop, "... Jump" on a side-scrolling
 * Level. The Glyphs follow the Active Device (keyboard keycaps, gamepad stick and buttons, the
 * felt touch buttons) and name only their control (`label="control"`), because the words next to
 * them already name the Actions: screen readers hear "W A S D Move".
 *
 * It stays hidden while the title Screen is open and disappears after {@link PLAY_HINT_SECONDS}
 * of simulated time, so it shows once, right after Play.
 *
 * @module
 */

import type { UiElement, UiRuntime } from "@toyart/engine";
import { actionGlyph, textElement } from "./menu_elements.ts";
import { TITLE_SCREEN } from "./title_screen.ts";

/** Seconds of play the hint stays (simulated time: Ticks do not run under the title Screen). */
export const PLAY_HINT_SECONDS = 10;

/** Element id of the hint. */
export const PLAY_HINT_ID = "play-hint";

/** Mounts the hint in the bottom Overlay Slot; returns the function that removes it. */
export function mountPlayHint(ui: UiRuntime): () => void {
  const hint = textElement(ui, "p", "toy-panel toy-text demo-play-hint");
  hint.id = PLAY_HINT_ID;
  const dash = hintPart(ui, "dash");
  const jump = hintPart(ui, "jump");
  hint.append(hintPart(ui, "move"), dash, jump);

  const bounds = [
    ui.hidden(
      hint,
      (world) =>
        ui.screens.isOpen(TITLE_SCREEN) || world.resource("time").elapsed >= PLAY_HINT_SECONDS,
    ),
    // Top-down Levels dash, side-scrolling Levels jump.
    ui.hidden(dash, (world) => world.resource("perspective").current !== "topDown"),
    ui.hidden(jump, (world) => world.resource("perspective").current === "topDown"),
  ];
  const unmount = ui.mount("bottom", hint);
  return () => {
    unmount();
    for (const bound of bounds) bound.dispose();
  };
}

/** "<Glyph> Name" for one Action. */
function hintPart(ui: UiRuntime, action: string): UiElement {
  const part = textElement(ui, "span", "demo-play-hint__part");
  part.append(
    actionGlyph(ui, action, "control"),
    " ",
    textElement(ui, "span", "", `action.${action}`),
  );
  return part;
}
