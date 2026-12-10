/**
 * The HUD objective: "Ring the bell at the camp to bring spring" on a plate with a flag icon in
 * the top-left Overlay Slot, until spring has come. It reads the world Flag `springArrived`, which
 * the spring transformation sets offline and the server sets (and keeps) in a Room, so a Player
 * who joins after spring never sees it.
 *
 * @module
 */

import { hudObjective, type UiRuntime, type World } from "@toyart/engine";
import type { IconName } from "@toyart/ui";

/** Element id of the objective (tests and CSS find it by this id). */
export const OBJECTIVE_ID = "objective";

/** The objective's icon, from the engine's icon sprite. */
export const OBJECTIVE_ICON: IconName = "flag";

/** The world Flag spring sets (`content/transformations/spring.transformation.json`). */
export const SPRING_FLAG = "springArrived";

/** The String Table key of the current objective, or null once spring has come. */
export function currentObjective(world: World): string | null {
  return world.resource("flags").get(SPRING_FLAG) ? null : "hud.objective.ringBell";
}

/** Mounts the objective; returns the function that removes it. */
export function mountObjective(ui: UiRuntime): () => void {
  const objective = hudObjective(ui, {
    key: currentObjective,
    label: "game.objective",
    icon: OBJECTIVE_ICON,
  });
  objective.element.id = OBJECTIVE_ID;
  const unmount = ui.mount("top-left", objective.element);
  return () => {
    unmount();
    objective.dispose();
  };
}
