/**
 * The sandbox goal prompt (M05 contract §16.6, UI-07, UI-06): a world-anchored bubble with an
 * `interact` Glyph and the text `prompt.goal` over the Level's goal flag while a Player Character is
 * within {@link GOAL_PROMPT_DISTANCE_M}, and a speech bubble (`speech.goal`) on the flag when the
 * Player reaches it.
 *
 * The System runs in `preRender` (a frame phase: it reads Tick results and touches only UI), finds
 * the goal of the current Level, anchors a fresh bubble to it (an anchor removes its element when
 * its Entity despawns, so every Level gets a new one), and writes the distance check into a UI cell
 * that the anchor reads through its `occluded` test. The anchor owns the element's `hidden`
 * attribute (§7.2), so a `ui.hidden` writer on the same element would be overridden.
 *
 * @module
 */

import {
  type Anchor,
  defineSystem,
  type EntityId,
  type UiCell,
  type UiElement,
  type UiRuntime,
} from "@toyart/engine";

/** The prompt shows while a Player Character is this close to the goal (m). */
export const GOAL_PROMPT_DISTANCE_M = 3;

/** Height of the bubble above the goal flag's origin (m). */
const PROMPT_OFFSET = { x: 0, y: 2.2, z: 0 } as const;

/** The anchored prompt of one goal Entity. */
interface AnchoredPrompt {
  readonly goal: EntityId;
  readonly anchor: Anchor;
}

/** Builds `<span class="toy-bubble toy-hud-text"><toy-glyph action="interact"> <span data-toy-text="prompt.goal"></span></span>`. */
function promptElement(ui: UiRuntime): UiElement {
  const document = ui.document!;
  const glyph = document.createElement("toy-glyph");
  glyph.setAttribute("action", "interact");
  glyph.setAttribute("label", "control"); // the text names the goal, not the key
  const text = document.createElement("span");
  text.setAttribute("data-toy-text", "prompt.goal");
  const bubble = document.createElement("span");
  bubble.setAttribute("class", "toy-bubble toy-hud-text");
  bubble.setAttribute("data-sandbox-prompt", "goal");
  bubble.append(glyph, " ", text);
  return bubble;
}

/** The goal prompt System and its teardown (one per sandbox UI Plugin instance, so per Game). */
export function createGoalPrompt() {
  let current: AnchoredPrompt | null = null;
  /** Whether a Player Character is near the goal (read by the anchor's occluded test). */
  let near: UiCell<boolean> | null = null;
  let reachedBefore = false;

  const drop = (): void => {
    if (current === null) return;
    current.anchor.dispose();
    current = null;
  };

  const system = defineSystem({
    doc:
      `Anchors the goal prompt over the goal flag, shows it within ${GOAL_PROMPT_DISTANCE_M} m of a Player Character, and says speech.goal when the goal is reached.`,
    phase: "preRender",
    queries: {
      goals: { with: ["goal", "transform"] },
      players: { with: ["playerInput", "transform"] },
    },
    run(world, { queries }) {
      const ui = world.resource("ui");
      if (ui.document === null) return; // headless without a fake document: no prompt
      near ??= ui.cell(false, { label: "sandbox.goalNear" });
      const nearCell = near;
      let goal = null;
      for (const entity of queries.goals) {
        goal = entity;
        break;
      }
      if (goal?.id !== current?.goal) {
        drop();
        if (goal !== null) {
          const element = promptElement(ui);
          const anchor = ui.anchor(element, {
            entity: goal,
            offset: PROMPT_OFFSET,
            clamp: true,
            // Hidden while no Player Character is near (also keeps it unmeasured until then).
            occluded: () => !nearCell.value,
          });
          current = { goal: goal.id, anchor };
          reachedBefore = world.resource("sandboxProgress").goalReached;
        }
      }
      if (goal === null) {
        nearCell.set(false);
        return;
      }
      const target = goal.transform!.position;
      let close = false;
      for (const player of queries.players) {
        const p = player.transform.position;
        const dx = p.x - target.x, dy = p.y - target.y, dz = p.z - target.z;
        if (dx * dx + dy * dy + dz * dz <= GOAL_PROMPT_DISTANCE_M * GOAL_PROMPT_DISTANCE_M) {
          close = true;
        }
      }
      nearCell.set(close);
      const reached = world.resource("sandboxProgress").goalReached;
      if (reached && !reachedBefore) ui.speech(goal, { key: "speech.goal" });
      reachedBefore = reached;
    },
  });

  return { system, dispose: drop };
}
