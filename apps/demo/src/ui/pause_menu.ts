/**
 * The pause menu (`demo.pause`), opened by `pause` (Escape / gamepad Start) through
 * `ui.screens.openOn` and, on phones, by the touch pause button `openOn` mounts:
 *
 * - Resume;
 * - a Graphics stepper (Automatic / Low / Medium / High): `settings.update({ quality })` switches
 *   the renderer (it compiles the new preset before showing it) and remembers the choice;
 * - the Language stepper;
 * - a read-only Controls list: each Action's name and its Glyph on the Active Device;
 * - with two Local Players (M20 §13.3), "Player 2 leaves": the Menu Owner leaves when it is Player
 *   2, else the last Player who joined ({@link leavingPlayer}); the menu closes and the engine
 *   despawns that Player's Character;
 * - Back to title (`ui.screens.replace(titleScreen)`).
 *
 * The menu holds Ticks while it is open (single player: the world freezes). The `menu` Binding
 * Context it pushes releases every held gameplay Action, so a held jump does not continue after
 * Resume. Arrow keys, the D-pad and the left stick move between items; left/right change a stepper.
 *
 * @module
 */

import {
  choiceStepper,
  defineScreen,
  type LocalPlayerSlot,
  type ScreenDefinition,
  type UiElement,
  type UiRuntime,
  type World,
} from "@toyart/engine";
import { languageStepper } from "./language_stepper.ts";
import { actionGlyph, menuButton, menuList, textElement, uiDocument } from "./menu_elements.ts";

/** Name of the pause menu Screen. */
export const PAUSE_MENU = "demo.pause";

/** What the Graphics stepper offers: a Quality Preset, or the automatic choice. */
export type QualityChoice = "auto" | "low" | "medium" | "high";

/** The Actions the Controls list shows, in this order. */
export const CONTROLS_LIST: readonly string[] = ["move", "jump", "dash", "interact"];

/** Options of {@link createPauseMenu}. */
export interface PauseMenuOptions {
  /** The Screen "Back to title" shows. */
  readonly titleScreen: ScreenDefinition;
  /**
   * The quality in use while the Player has not picked one (the page passes the renderer's state;
   * `?quality=` or the automatic choice). Default: "auto".
   */
  readonly currentQuality?: () => QualityChoice;
}

/** The Graphics stepper's value: the Player's stored pick, else what the Game runs now. */
export function shownQuality(world: World, options: PauseMenuOptions): QualityChoice {
  return world.resource("settings").value.quality ?? options.currentQuality?.() ?? "auto";
}

/**
 * The Local Player the pause menu's Leave button removes: the Menu Owner (`owner`) when it is not
 * Player 1, else the joined Player with the highest slot; null while Player 1 is alone (no button).
 */
export function leavingPlayer(world: World, owner: LocalPlayerSlot): LocalPlayerSlot | null {
  const localPlayers = world.resource("localPlayers");
  if (owner !== 0 && localPlayers.player(owner) !== null) return owner;
  const players = localPlayers.players;
  const last = players[players.length - 1];
  return last === undefined || last.slot === 0 ? null : last.slot;
}

/** Creates the pause menu Screen definition. */
export function createPauseMenu(options: PauseMenuOptions): ScreenDefinition {
  return defineScreen({
    name: PAUSE_MENU,
    doc:
      "Pause menu: resume, graphics quality, language, Player 2 leaves (local co-op), controls, back to title.",
    holdTicks: true,
    mount(host) {
      const ui = host.ui;
      const title = textElement(ui, "h1", "toy-heading", "menu.paused");
      title.setAttribute("data-toy-screen-title", "");

      const resume = menuButton(
        ui,
        "menu.resume",
        () => host.close(),
        "toy-button toy-button--primary",
      );
      resume.id = "demo-resume";
      const quality = choiceStepper<QualityChoice>(ui, {
        labelKey: "menu.quality",
        choices: [
          { value: "auto", key: "quality.auto" },
          { value: "low", key: "quality.low" },
          { value: "medium", key: "quality.medium" },
          { value: "high", key: "quality.high" },
        ],
        value: (world) => shownQuality(world, options),
        onChange: (choice) => host.world.resource("settings").update({ quality: choice }),
      });
      quality.element.setAttribute("data-demo-setting", "quality");
      const language = languageStepper(ui);
      language.element.setAttribute("data-demo-setting", "language");
      const items = [resume, quality.element, language.element];
      const leaving = leavingPlayer(host.world, host.player);
      if (leaving !== null) {
        const leave = menuButton(ui, "menu.leavePlayer", () => {
          host.close();
          host.world.resource("localPlayers").leave(leaving);
        });
        leave.setAttribute("data-toy-args", JSON.stringify({ n: leaving + 1 }));
        leave.id = "demo-leave";
        items.push(leave);
      }
      const menu = menuList(ui, items);

      const controlsTitle = textElement(ui, "h2", "toy-text demo-subheading", "menu.controls");
      const controls = controlsList(ui);

      const backToTitle = menuButton(
        ui,
        "menu.quit",
        () => ui.screens.replace(options.titleScreen),
      );
      backToTitle.id = "demo-back-to-title";
      const end = menuList(ui, [backToTitle]);

      host.element.append(title, menu, controlsTitle, controls, end);
      // One vertical focus group over the whole Screen: up/down walk Resume, Graphics, Language
      // and Back to title (the Controls list has nothing to focus) and wrap at both ends;
      // left/right change a stepper and do nothing on a button.
      host.focusGroup(host.element);
    },
  });
}

/** The read-only Controls list: "<Action name> <Glyph>" rows (no focusable items). */
function controlsList(ui: UiRuntime): UiElement {
  const rows = CONTROLS_LIST.map((action) => {
    const row = uiDocument(ui).createElement("span");
    row.setAttribute("class", "toy-text demo-control");
    // The visible name says the Action, so the Glyph is named by its control only.
    row.append(
      textElement(ui, "span", "", `action.${action}`),
      " ",
      actionGlyph(ui, action, "control"),
    );
    return row;
  });
  const list = menuList(ui, rows);
  list.setAttribute("class", "toy-list demo-controls");
  return list;
}
