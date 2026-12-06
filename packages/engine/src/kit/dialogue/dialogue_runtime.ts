/**
 * Running dialogues (M16 contract §13.2): one session per Local Player slot; lines without choices
 * show as speech bubbles, choices open the Screen `engine.kit.dialogue` (headless: through
 * `DialogueSession.choose`). Online, a choice with effects or conditions calls `ChooseDialogue`.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import type { AssetId } from "@toyart/assets";

/** A running dialogue of one Local Player. */
export interface DialogueSession {
  /** The dialogue's Asset ID. */
  readonly dialogue: string;
  /** The current node id. */
  readonly node: string;
  /** The Local Player slot it runs for. */
  readonly slot: number;
  /** Resolves with the last node when the dialogue ends. */
  readonly closed: Promise<string>;
  /** Chooses a choice of the current node (online: waits for the server's answer). */
  choose(choiceId: string): Promise<void>;
  /** Ends the dialogue now. */
  close(): void;
}

/** Options of {@link startDialogue}. */
export interface StartDialogueOptions {
  /** The speaking Entity (bubbles anchor to it); default null. */
  readonly speaker?: EntityId | null;
  /** The Local Player slot; default 0. */
  readonly slot?: number;
}

/**
 * Starts a dialogue for a Local Player; resolves once its document is loaded and the first node is
 * shown. A second start for a slot with an open session resolves to the open session.
 */
export function startDialogue(
  _world: World,
  _dialogue: AssetId,
  _options: StartDialogueOptions = {},
): Promise<DialogueSession> {
  return Promise.reject(new Error("not implemented: startDialogue"));
}
