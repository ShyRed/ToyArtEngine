/**
 * The pure rules of a dialogue (M16 contract §13): conditions on Flags, effects on Flags (`add`
 * saturates at int32), skipping nodes whose conditions fail and the open choices of a node. The
 * server's `ChooseDialogue` handler follows the same rules.
 *
 * @module
 */

import { type FlagsResource, toInt32 } from "../flags/flags_resource.ts";
import type {
  DialogueChoice,
  DialogueCondition,
  DialogueDocument,
  DialogueEffect,
  DialogueNode,
} from "./dialogue_format.ts";

/** Reads Flags (the `flags` Resource, or null for "every Flag is 0"). */
export type FlagReader = Pick<FlagsResource, "get"> | null;

/** True when every condition holds (an empty or missing list holds). */
export function conditionsPass(
  flags: FlagReader,
  conditions: readonly DialogueCondition[] | undefined,
): boolean {
  if (conditions === undefined) return true;
  for (const condition of conditions) {
    const value = flags?.get(condition.flag, condition.scope ?? "world") ?? 0;
    switch (condition.op) {
      case "eq":
        if (value !== condition.value) return false;
        break;
      case "ne":
        if (value === condition.value) return false;
        break;
      case "gte":
        if (value < condition.value) return false;
        break;
      case "lte":
        if (value > condition.value) return false;
        break;
    }
  }
  return true;
}

/** Applies effects in order through `flags.set` (offline only; online the server applies them). */
export function applyEffects(
  flags: FlagsResource,
  effects: readonly DialogueEffect[] | undefined,
): void {
  if (effects === undefined) return;
  for (const effect of effects) {
    const scope = effect.scope ?? "world";
    const value = effect.op === "set" ? effect.value : flags.get(effect.flag, scope) + effect.value;
    flags.set(effect.flag, toInt32(value), scope);
  }
}

/** The node with `id`, or undefined. */
export function nodeById(document: DialogueDocument, id: string): DialogueNode | undefined {
  return document.nodes.find((node) => node.id === id);
}

/**
 * The node to show for `id`: nodes whose conditions fail are skipped to their `next` (a node with
 * choices has none, so it ends the dialogue). Null when the dialogue ends; a loop of skipped nodes
 * ends it too.
 */
export function resolveNode(
  document: DialogueDocument,
  id: string | null,
  flags: FlagReader,
): DialogueNode | null {
  for (let steps = 0; id !== null && steps <= document.nodes.length; steps++) {
    const node = nodeById(document, id);
    if (node === undefined) return null;
    if (conditionsPass(flags, node.conditions)) return node;
    id = node.choices === undefined ? node.next ?? null : null;
  }
  return null;
}

/** The choices of `node` whose conditions pass, in document order. */
export function openChoices(node: DialogueNode, flags: FlagReader): DialogueChoice[] {
  return (node.choices ?? []).filter((choice) => conditionsPass(flags, choice.conditions));
}

/** True when choosing `choice` needs the server online (it has conditions or effects). */
export function choiceNeedsServer(choice: DialogueChoice): boolean {
  return (choice.conditions?.length ?? 0) > 0 || (choice.effects?.length ?? 0) > 0;
}
