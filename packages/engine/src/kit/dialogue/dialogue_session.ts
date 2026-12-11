/**
 * One running dialogue (M16 contract §13.2): shows nodes (speech bubbles for lines without
 * choices, the Screen `engine.kit.dialogue` for choices), applies choices offline or asks the
 * server online, and ends. The `kitDialogue.run` System drives its Tick-timed parts.
 *
 * Portraits (M22 §15.1): when the speaking Entity has a `toyFigure`, `begin` asks
 * `game.figures.portrait` for it; nodes spoken by the session's first speaker (the first node with a
 * `speakerKey`) show it, other speakers none. A node shown while it renders gets `""` (the frame
 * shows the speaker's initial); nodes shown later get the image.
 *
 * Internal; the public entry is `startDialogue`.
 *
 * @module
 */

import type { EntityId, World } from "@toyart/core";
import { ChooseDialogue, GameActionError } from "@toyart/net";
import type { LocalPlayerSlot } from "@toyart/input";
import type { ScreenHandle, SpeechHandle } from "@toyart/ui";
import type { GameBase } from "../../game.ts";
import type { FlagsResource } from "../flags/flags_resource.ts";
import { kitErrors } from "../kit_errors.ts";
import { isOnline } from "../kit_simulates_here.ts";
import { optionalResource } from "../npc/npc_world.ts";
import {
  applyEffects,
  choiceNeedsServer,
  nodeById,
  openChoices,
  resolveNode,
} from "./dialogue_flow.ts";
import type { DialogueDocument, DialogueNode } from "./dialogue_format.ts";
import type { DialogueSession } from "./dialogue_runtime.ts";
import { DIALOGUE_SCREEN } from "./dialogue_screen.ts";

/** A dialogue event waiting for the next Tick (sessions start and end outside Ticks). */
export type QueuedDialogueEvent =
  | {
    readonly kind: "dialogueStarted";
    readonly dialogue: string;
    readonly speaker: EntityId | null;
    readonly slot: number;
  }
  | {
    readonly kind: "dialogueEnded";
    readonly dialogue: string;
    readonly speaker: EntityId | null;
    readonly slot: number;
    readonly node: string;
  };

/** What a session needs from its World. */
export interface DialogueSessionContext {
  readonly world: World;
  readonly game: GameBase;
  readonly document: DialogueDocument;
  readonly slot: number;
  readonly speaker: EntityId | null;
  /** Hold time of choice-less lines (s). */
  readonly bubbleS: number;
  /** Queues an event for the System. */
  queue(event: QueuedDialogueEvent): void;
  /** Called once when the session ends. */
  ended(session: DialogueSessionImpl): void;
}

/** The session object behind {@link DialogueSession}. */
export class DialogueSessionImpl implements DialogueSession {
  readonly dialogue: string;
  readonly slot: number;
  readonly closed: Promise<string>;
  #node = "";
  #ended = false;
  #busy = false;
  #resolve!: (node: string) => void;
  #bubble: SpeechHandle | null = null;
  #screen: ScreenHandle | null = null;
  /** Ticks left on a choice-less line shown without a bubble (headless); -1 while not waiting. */
  #waitTicks = -1;
  /** True while a choice-less line is waiting (with or without a bubble). */
  #waiting = false;
  /** The speaker's portrait URL (`""` while rendering), or null without a Toy Figure. */
  #portrait: string | null = null;
  /** The `speakerKey` of the first node that names one (the speaker the portrait shows). */
  #firstSpeakerKey: string | undefined = undefined;
  readonly #context: DialogueSessionContext;

  constructor(context: DialogueSessionContext) {
    this.#context = context;
    this.dialogue = context.document.id;
    this.slot = context.slot;
    this.closed = new Promise((resolve) => this.#resolve = resolve);
  }

  get node(): string {
    return this.#node;
  }

  /** True once the dialogue ended. */
  get ended(): boolean {
    return this.#ended;
  }

  /** The speaking Entity, or null. */
  get speaker(): EntityId | null {
    return this.#context.speaker;
  }

  /** Shows the first node and queues `dialogueStarted`. */
  begin(): void {
    const { document, speaker, slot } = this.#context;
    this.#context.queue({ kind: "dialogueStarted", dialogue: document.id, speaker, slot });
    this.#requestPortrait();
    this.#show(document.start);
  }

  choose(choiceId: string): Promise<void> {
    if (this.#ended) return Promise.resolve();
    const node = nodeById(this.#context.document, this.#node);
    const choice = node === undefined || this.#busy
      ? undefined
      : openChoices(node, this.#flags()).find((open) => open.id === choiceId);
    if (node === undefined || choice === undefined) {
      return Promise.reject(kitErrors.invalidDialogue({
        dialogue: this.dialogue,
        path: `node "${this.#node}"`,
        problem: `choice "${choiceId}" is not open${this.#busy ? " (an answer is pending)" : ""}`,
      }));
    }
    const { world, game } = this.#context;
    if (!isOnline(world)) {
      const flags = this.#flags();
      if (flags !== null) applyEffects(flags, choice.effects);
      this.#show(choice.next);
      return Promise.resolve();
    }
    if (!choiceNeedsServer(choice)) {
      this.#show(choice.next);
      return Promise.resolve();
    }
    this.#busy = true;
    const speakerNetId = this.#speakerNetId();
    return game.actions.call(ChooseDialogue, {
      dialogue: this.dialogue,
      node: node.id,
      choice: choice.id,
      speakerNetId,
    }, { player: this.slot as LocalPlayerSlot }).then(
      (result) => {
        this.#busy = false;
        if (!this.#ended) this.#show(result.next === "" ? null : result.next);
      },
      (error: unknown) => {
        this.#busy = false;
        this.#toast(error);
        this.#end(node.id);
        throw error;
      },
    );
  }

  close(): void {
    this.#end(this.#node);
  }

  /** One Tick: counts down a headless line and follows a press of interact or menuConfirm. */
  tick(pressed: boolean): void {
    if (this.#ended || !this.#waiting) return;
    if (pressed) {
      if (this.#bubble !== null && !this.#bubble.revealed) this.#bubble.skip();
      else this.#advance();
      return;
    }
    if (this.#waitTicks > 0 && --this.#waitTicks === 0) this.#advance();
  }

  /** Follows the current choice-less node's `next`. */
  #advance(): void {
    const node = nodeById(this.#context.document, this.#node);
    this.#show(node?.next ?? null);
  }

  /** Shows node `id` (skipping nodes whose conditions fail), or ends at the current node. */
  #show(id: string | null): void {
    this.#clearUi();
    const node = resolveNode(this.#context.document, id, this.#flags());
    if (node === null) {
      this.#end(this.#node);
      return;
    }
    this.#node = node.id;
    this.#firstSpeakerKey ??= node.speakerKey;
    if (node.choices !== undefined) this.#showChoices(node);
    else this.#showLine(node);
  }

  #showChoices(node: DialogueNode): void {
    const choices = openChoices(node, this.#flags());
    if (choices.length === 0) {
      this.#end(node.id);
      return;
    }
    const ui = this.#context.game.ui;
    if (ui.document === null) return;
    const portrait = this.#portraitFor(node);
    this.#screen = ui.screens.push(DIALOGUE_SCREEN, {
      ...(node.speakerKey === undefined ? {} : { speakerKey: node.speakerKey }),
      ...(portrait === null ? {} : { portrait }),
      textKey: node.textKey,
      choices,
      choose: (choiceId) => void this.choose(choiceId).catch(() => {}),
      close: () => this.close(),
    }, { player: this.slot as LocalPlayerSlot });
  }

  /** Asks for the speaker's portrait when it has a Toy Figure and the Game shows UI. */
  #requestPortrait(): void {
    const { world, game, speaker } = this.#context;
    if (speaker === null || game.ui.document === null) return;
    const entity = world.get(speaker);
    if (entity?.toyFigure === undefined) return;
    this.#portrait = "";
    game.figures.portrait(entity).then(
      (url) => {
        if (!this.#ended) this.#portrait = url;
      },
      () => {}, // the frame keeps the initial
    );
  }

  /** The portrait a node shows: the first speaker's, else none. */
  #portraitFor(node: DialogueNode): string | null {
    if (this.#portrait === null || node.speakerKey === undefined) return null;
    return node.speakerKey === this.#firstSpeakerKey ? this.#portrait : null;
  }

  #showLine(node: DialogueNode): void {
    const { world, game, speaker, bubbleS } = this.#context;
    this.#waiting = true;
    const entity = speaker === null ? undefined : world.get(speaker);
    if (game.ui.document !== null && entity !== undefined) {
      const bubble = game.ui.speech(entity, { key: node.textKey, holdSeconds: bubbleS });
      this.#bubble = bubble;
      this.#waitTicks = -1;
      void bubble.closed.then(() => {
        if (this.#bubble === bubble) this.#advance();
      });
      return;
    }
    this.#waitTicks = Math.max(1, Math.ceil(bubbleS * game.time.tickRate));
  }

  #clearUi(): void {
    this.#waiting = false;
    this.#waitTicks = -1;
    const bubble = this.#bubble;
    this.#bubble = null;
    bubble?.dismiss();
    const screen = this.#screen;
    this.#screen = null;
    screen?.close();
  }

  #end(node: string): void {
    if (this.#ended) return;
    this.#ended = true;
    this.#clearUi();
    const { document, speaker, slot } = this.#context;
    this.#context.queue({ kind: "dialogueEnded", dialogue: document.id, speaker, slot, node });
    this.#context.ended(this);
    this.#resolve(node);
  }

  #flags(): FlagsResource | null {
    return optionalResource<FlagsResource>(this.#context.world, "flags");
  }

  #speakerNetId(): number {
    const { world, speaker } = this.#context;
    if (speaker === null) return 0;
    const entity = world.get(speaker) as { netEntity?: { netId: number } } | undefined;
    return entity?.netEntity?.netId ?? 0;
  }

  /** A localized toast for a refused choice (the server's Game error, else the generic text). */
  #toast(error: unknown): void {
    const { game } = this.#context;
    if (error instanceof GameActionError) {
      game.ui.toasts.show({ text: game.actions.localize(error), kind: "warning" });
    } else {
      game.ui.toasts.show({ key: "engine.kit.unknownChoice", kind: "warning" });
    }
  }
}
