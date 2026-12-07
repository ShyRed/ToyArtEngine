/**
 * The pause Screen: a "Paused" heading, a Resume button and a Leave button for local co-op.
 * `game_ui_plugin.ts` opens it on the `pause` Action (Escape / gamepad Start; a touch pause button
 * on phones). While it is open the world holds still (`holdTicks`), and Resume, Escape or Start
 * close it again.
 *
 * Leave removes a second Local Player (the one who opened the menu, else the last one who joined;
 * {@link leavingSlot}). It is disabled while one Player plays, which is always the case until you
 * turn on `localPlayers` in `toyart.project.ts`.
 *
 * Texts are String Table keys in `data-toy-text`: the engine fills in the words when the element is
 * mounted and again after a language switch. Elements are created through `ui.document`, never the
 * global `document`, so the Screen also works in headless tests with a fake document.
 *
 * @module
 */

import {
  defineScreen,
  type LocalPlayers,
  type LocalPlayerSlot,
  type ScreenDefinition,
} from "@toyart/engine";

/** Name of the pause Screen. */
export const PAUSE_SCREEN = "game.pause";

/**
 * The Local Player the Leave button removes: the Player who opened the menu (`owner`) unless that
 * is Player 1, else the joined Player with the highest slot; null while Player 1 is alone.
 */
export function leavingSlot(players: LocalPlayers, owner: LocalPlayerSlot): LocalPlayerSlot | null {
  if (owner !== 0 && players.player(owner) !== null) return owner;
  const last = players.players[players.players.length - 1];
  return last === undefined || last.slot === 0 ? null : last.slot;
}

/** The pause Screen definition. */
export const pauseScreen: ScreenDefinition = defineScreen({
  name: PAUSE_SCREEN,
  doc: "Pause: the world holds still until Resume.",
  holdTicks: true,
  mount(host) {
    const document = host.ui.document!; // mount only runs with a document
    const title = document.createElement("h1");
    title.setAttribute("class", "toy-heading");
    title.setAttribute("data-toy-text", "menu.paused");
    title.setAttribute("data-toy-screen-title", "");

    const resume = document.createElement("button");
    resume.setAttribute("type", "button");
    resume.setAttribute("class", "toy-button toy-button--primary");
    resume.setAttribute("data-toy-text", "menu.resume");
    resume.id = "resume";
    resume.addEventListener("click", () => host.close());

    const localPlayers = host.world.resource("localPlayers");
    const leaving = leavingSlot(localPlayers, host.player);
    const leave = document.createElement("button");
    leave.setAttribute("type", "button");
    leave.setAttribute("class", "toy-button");
    leave.setAttribute("data-toy-text", "coop.leave"); // an engine string: "Leave"
    leave.id = "leave";
    if (leaving === null) leave.setAttribute("disabled", "");
    leave.addEventListener("click", () => {
      if (leaving === null) return;
      host.close();
      localPlayers.leave(leaving);
    });

    host.element.append(title, resume, leave);
    // Arrow keys, the D-pad and the left stick move the focus between the Screen's buttons.
    host.focusGroup(host.element);
  },
});
