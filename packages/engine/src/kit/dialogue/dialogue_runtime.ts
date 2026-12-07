/**
 * Running dialogues (M16 contract §13.2): one session per Local Player slot; lines without choices
 * show as speech bubbles, choices open the Screen `engine.kit.dialogue` (headless: through
 * `DialogueSession.choose`). Online, a choice with effects or conditions calls `ChooseDialogue`.
 *
 * @module
 */

import { type EntityId, isToyArtError, type World } from "@toyart/core";
import type { AssetId } from "@toyart/assets";
import { linkedGame } from "../../game_link.ts";
import { holdPrompt } from "../interaction/interaction_prompts.ts";
import { kitErrors } from "../kit_errors.ts";
import { assertValidDialogue } from "./dialogue_format.ts";
import { DialogueSessionImpl, type QueuedDialogueEvent } from "./dialogue_session.ts";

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

/** The dialogues of one World: open sessions (and starts in flight) by slot, queued events. */
export interface DialogueStore {
  readonly sessions: Map<number, Promise<DialogueSessionImpl>>;
  readonly open: Map<number, DialogueSessionImpl>;
  readonly events: QueuedDialogueEvent[];
  /**
   * The Tick each slot's last dialogue ended on: the press that closes a dialogue also reaches
   * `kitInteraction.focus` that Tick, and its `interacted` must not start the dialogue again.
   */
  readonly endedTick: Map<number, number>;
}

/** Default hold time of choice-less lines without a `dialogueSpeaker` (s). */
export const DIALOGUE_DEFAULT_BUBBLE_S = 3;

const stores = new WeakMap<World, DialogueStore>();

/** The World's dialogue store (created on first use). */
export function dialogueStoreOf(world: World): DialogueStore {
  let store = stores.get(world);
  if (store === undefined) {
    store = { sessions: new Map(), open: new Map(), events: [], endedTick: new Map() };
    stores.set(world, store);
  }
  return store;
}

/**
 * Starts a dialogue for a Local Player; resolves once its document is loaded and the first node is
 * shown. A second start for a slot with an open session resolves to the open session. Rejects
 * with TAE9039 when the document is invalid.
 */
export function startDialogue(
  world: World,
  dialogue: AssetId,
  options: StartDialogueOptions = {},
): Promise<DialogueSession> {
  const store = dialogueStoreOf(world);
  const slot = options.slot ?? 0;
  const running = store.sessions.get(slot);
  if (running !== undefined) return running;
  const game = linkedGame(world);
  if (game === null) {
    return Promise.reject(kitErrors.invalidDialogue({
      dialogue,
      path: "(root)",
      problem: "no running Game is linked to this World",
    }));
  }
  const speaker = options.speaker ?? null;
  const started = game.assets.document(dialogue).catch((error: unknown) => {
    throw asDialogueError(error, dialogue);
  }).then((loaded) => {
    const document = assertValidDialogue(loaded, dialogue);
    const speakerData = speaker === null ? undefined : world.get(speaker)?.dialogueSpeaker;
    const session = new DialogueSessionImpl({
      world,
      game,
      document,
      slot,
      speaker,
      bubbleS: speakerData?.bubbleS ?? DIALOGUE_DEFAULT_BUBBLE_S,
      queue: (event) => store.events.push(event),
      ended: (done) => {
        if (store.open.get(slot) === done) {
          store.open.delete(slot);
          holdPrompt(world, slot, false);
        }
        store.endedTick.set(slot, world.resource("time").tick);
        if (store.sessions.get(slot) === started) store.sessions.delete(slot);
      },
    });
    store.open.set(slot, session);
    holdPrompt(world, slot, true);
    session.begin();
    return session;
  });
  store.sessions.set(slot, started);
  started.catch(() => {
    if (store.sessions.get(slot) === started) store.sessions.delete(slot);
  });
  return started;
}

/** A load failure of an invalid document (TAE7201) as TAE9039 with its first problem's path. */
function asDialogueError(error: unknown, dialogue: string): unknown {
  if (!isToyArtError(error, "TAE7201") || error.problems.length === 0) return error;
  const first = error.problems[0];
  return kitErrors.invalidDialogue({
    dialogue,
    path: first.path === "" ? "(root)" : first.path,
    problem: first.message,
  });
}
