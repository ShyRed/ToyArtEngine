/**
 * System `kitInteraction.prompts` (M16 contract §4; preRender, browser only): one anchored element
 * per focused slot (`.toy-kit-prompt`, `ui.anchor` on the interactable at its `offset`) holding a
 * `<toy-glyph action player>` and the localized `promptKey` (`data-toy-text`, so a locale change
 * re-renders it). The border takes the Player Colour while two or more Local Players are joined.
 * A slot's prompt hides while a Screen it owns as Menu Owner is open, and while another kit feature
 * holds it ({@link holdPrompt}: a dialogue whose speech bubble sits where the prompt would). At most
 * `KitOptions.interaction.maxPrompts` slots (in slot order) show prompts. Headless Games (no ui
 * document) show none. Elements are built when a slot's focus changes, never per Frame.
 *
 * @module
 */

import { defineSystem, type EntityId, type World } from "@toyart/core";
import { type Anchor, localPlayerColorVariable, type UiElement } from "@toyart/ui";

/** The CSS class of a prompt element. */
export const PROMPT_CLASS = "toy-kit-prompt";

/** One slot's shown prompt. */
interface Prompt {
  readonly entity: EntityId;
  readonly anchor: Anchor;
  readonly element: UiElement;
  coop: boolean;
}

/** The prompts of one World. */
interface PromptState {
  readonly prompts: (Prompt | null)[];
}

const states = new WeakMap<World, PromptState>();

/** Slots whose prompt another kit feature holds hidden, per World. */
const holds = new WeakMap<World, boolean[]>();

/**
 * Hides (`held` true) or shows again `slot`'s prompt (kit-internal: the dialogue holds it while a
 * session of that slot is open, so the prompt never covers the speech bubble).
 */
export function holdPrompt(world: World, slot: number, held: boolean): void {
  let slots = holds.get(world);
  if (slots === undefined) {
    if (!held) return;
    slots = [false, false, false, false];
    holds.set(world, slots);
  }
  slots[slot] = held;
}

function stateOf(world: World): PromptState {
  let state = states.get(world);
  if (state === undefined) {
    state = { prompts: [null, null, null, null] };
    states.set(world, state);
  }
  return state;
}

/** Removes every prompt of `world` (Plugin teardown). */
export function disposePrompts(world: World): void {
  const state = states.get(world);
  if (state === undefined) return;
  for (let slot = 0; slot < state.prompts.length; slot++) state.prompts[slot]?.anchor.dispose();
  states.delete(world);
  holds.delete(world);
}

/** The interactable whose prompt `slot` shows now, or null (tests and automation). */
export function promptEntityOf(world: World, slot: number): EntityId | null {
  return states.get(world)?.prompts[slot]?.entity ?? null;
}

/** System `kitInteraction.prompts` for at most `maxPrompts` slots. */
export function createPromptSystem(maxPrompts: number) {
  return defineSystem({
    phase: "preRender",
    doc:
      "Shows an anchored prompt (Glyph and verb) above the interactable each Local Player focuses; browser only.",
    run(world) {
      const ui = world.resource("ui");
      if (ui.document === null) return;
      const state = stateOf(world);
      const focus = world.resource("interactionFocus");
      const coop = world.resource("localPlayers").count >= 2;
      const screens = ui.screens;
      const held = holds.get(world);
      for (let slot = 0; slot < 4; slot++) {
        const hidden = slot >= maxPrompts || held?.[slot] === true ||
          (screens.top !== null && screens.owner === slot);
        const wanted = hidden ? null : focus.focus(slot);
        const prompt = state.prompts[slot];
        if (prompt !== null && prompt.entity === wanted) {
          if (prompt.coop !== coop) setCoopBorder(prompt, slot, coop);
          continue;
        }
        prompt?.anchor.dispose();
        state.prompts[slot] = wanted === null ? null : createPrompt(world, slot, wanted, coop);
      }
    },
  });
}

function createPrompt(world: World, slot: number, id: EntityId, coop: boolean): Prompt | null {
  const ui = world.resource("ui");
  const document = ui.document;
  const entity = world.get(id);
  const interactable = entity?.interactable;
  if (document === null || entity === undefined || interactable === undefined) return null;
  const element = document.createElement("span");
  element.classList.add(PROMPT_CLASS);
  element.setAttribute("data-player", String(slot + 1));
  const glyph = document.createElement("toy-glyph");
  glyph.setAttribute("action", interactable.action);
  glyph.setAttribute("player", String(slot));
  glyph.setAttribute("label", "none");
  const verb = document.createElement("span");
  verb.classList.add(`${PROMPT_CLASS}__verb`);
  verb.setAttribute("data-toy-text", interactable.promptKey);
  verb.textContent = ui.localization.t(interactable.promptKey);
  element.append(glyph, verb);
  const anchor = ui.anchor(element, { entity, offset: interactable.offset });
  const prompt: Prompt = { entity: id, anchor, element, coop: false };
  setCoopBorder(prompt, slot, coop);
  return prompt;
}

function setCoopBorder(prompt: Prompt, slot: number, coop: boolean): void {
  prompt.coop = coop;
  if (coop) {
    prompt.element.style.setProperty("border-color", `var(${localPlayerColorVariable(slot)})`);
  } else prompt.element.style.removeProperty("border-color");
}
