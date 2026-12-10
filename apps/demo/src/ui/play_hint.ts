/**
 * The controls hint at the bottom of the screen for the first seconds of play, spoken by the
 * wind-up toy: "<move Glyph> Move  <dash Glyph> Dash" on the top-down Levels, "... Jump" on a
 * side-scrolling Level. The Glyphs follow the Active Device (keyboard keycaps, gamepad stick and
 * buttons, the felt touch buttons) and name only their control (`label="control"`), because the
 * words next to them already name the Actions: screen readers hear "W A S D Move".
 *
 * Since M22 (§15.1, §17) it has the layout of the dialogue box v2: a portrait frame (the wind-up
 * key icon), a speaker plate ("Windup") and the line. It stays a HUD element, not a dialogue
 * Screen, so it never takes focus or holds Ticks while the Player starts to move.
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

/** Class of the line that holds the Action parts (tests read it). */
export const PLAY_HINT_LINE_CLASS = "demo-dialog__line";

/** Mounts the hint in the bottom Overlay Slot; returns the function that removes it. */
export function mountPlayHint(ui: UiRuntime): () => void {
  const hint = textElement(ui, "div", "toy-panel demo-play-hint demo-dialog");
  hint.id = PLAY_HINT_ID;
  const portrait = textElement(ui, "span", "demo-dialog__portrait");
  portrait.setAttribute("aria-hidden", "true");
  const icon = textElement(ui, "toy-icon", "");
  icon.setAttribute("name", "key");
  portrait.append(icon);
  const speaker = textElement(ui, "p", "demo-dialog__plate", "hint.speaker");
  const line = textElement(ui, "p", `toy-text ${PLAY_HINT_LINE_CLASS}`);
  const dash = hintPart(ui, "dash");
  const jump = hintPart(ui, "jump");
  line.append(hintPart(ui, "move"), dash, jump);
  const body = textElement(ui, "div", "demo-dialog__body");
  body.append(speaker, line);
  hint.append(portrait, body);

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
