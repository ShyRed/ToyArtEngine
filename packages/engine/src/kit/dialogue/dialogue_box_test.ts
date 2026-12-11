/**
 * Dialogue v2 in the kit (M22 §15.1): the Screen `engine.kit.dialogue` builds the dialogue box
 * (the line types, then the choices), a speaker with a Toy Figure gets a portrait frame with the
 * speaker's initial while (and, headless, after) `game.figures.portrait` resolves, and nodes of
 * another speaker show no frame.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { EntityId } from "@toyart/core";
import { createGame } from "../../create_game.ts";
import type { HeadlessGame } from "../../game.ts";
import { memoryContent } from "../../testing/memory_content.ts";
import { FakeUiDocument, type FakeUiElement } from "../../../../ui/src/testing/fake_dom.ts";
import { createFlagsPlugin } from "../flags/flags_plugin.ts";
import "../interaction/interaction_focus.ts"; // the interactionFocus Resource type
import { resolveKitOptions } from "../kit_options.ts";
import { createDialoguePlugin } from "./dialogue_plugin.ts";
import { startDialogue } from "./dialogue_runtime.ts";

const TALK = {
  type: "dialogue",
  formatVersion: 1,
  id: "dialogue.talk",
  start: "hello",
  nodes: [
    {
      id: "hello",
      speakerKey: "npc.gardener",
      textKey: "dialogue.talk.hello",
      choices: [{ id: "ask", textKey: "dialogue.talk.ask", next: "other" }],
    },
    {
      id: "other",
      speakerKey: "npc.crow",
      textKey: "dialogue.talk.crow",
      choices: [{ id: "bye", textKey: "dialogue.talk.bye", next: null }],
    },
  ],
} as const;

async function talkGame(): Promise<{ game: HeadlessGame; document: FakeUiDocument }> {
  const content = await memoryContent([TALK]);
  const document = new FakeUiDocument();
  const game = createGame({
    headless: true,
    assets: content.assets,
    ui: { document },
    plugins: [createFlagsPlugin(), createDialoguePlugin(resolveKitOptions())],
  });
  await game.start();
  game.ui.localization.addTable({
    type: "stringTable",
    formatVersion: 1,
    id: "data.strings-talk",
    locale: "en",
    strings: {
      "npc.gardener": "gardener",
      "npc.crow": "Crow",
      "dialogue.talk.hello": "Hello!",
      "dialogue.talk.ask": "Ask",
      "dialogue.talk.crow": "Caw.",
      "dialogue.talk.bye": "Bye",
    },
  });
  return { game, document };
}

async function settle(game: HeadlessGame, frames = 3): Promise<void> {
  for (let i = 0; i < frames; i++) {
    game.step(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

function dialogueRoot(document: FakeUiDocument): FakeUiElement {
  const root = document.body!.querySelector(".toy-dialog--v2");
  assert(root !== null, "the dialogue box is mounted");
  return root;
}

Deno.test("the first speaker's Toy Figure gets a portrait frame with the initial; others none", async () => {
  const { game, document } = await talkGame();
  try {
    const speaker = game.world.spawn({ transform: {}, toyFigure: { seed: 4 } });
    const session = await startDialogue(game.world, "dialogue.talk" as never, {
      speaker: speaker.id as EntityId,
    });
    await settle(game);
    const first = dialogueRoot(document);
    const frame = first.querySelector(".toy-dialog__portrait")!;
    assertEquals(frame.getAttribute("data-toy-portrait"), "initial", "headless: no image");
    assertEquals(frame.querySelector(".toy-dialog__initial")!.textContent, "G");
    assertEquals(first.querySelector(".toy-dialog__plate")!.textContent, "gardener");
    const ask = first.querySelector('button[data-toy-action="ask"]');
    assert(ask !== null, "a headless step shows the whole line, then the choices");
    await session.choose("ask");
    await settle(game);
    const second = dialogueRoot(document);
    assertEquals(second.querySelector(".toy-dialog__portrait"), null, "another speaker");
    await session.choose("bye");
  } finally {
    game.stop();
  }
});

Deno.test("a speaker without a Toy Figure shows no portrait frame", async () => {
  const { game, document } = await talkGame();
  try {
    const speaker = game.world.spawn({ transform: {} });
    const session = await startDialogue(game.world, "dialogue.talk" as never, {
      speaker: speaker.id as EntityId,
    });
    await settle(game);
    assertEquals(dialogueRoot(document).querySelector(".toy-dialog__portrait"), null);
    session.close();
  } finally {
    game.stop();
  }
});
