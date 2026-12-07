/**
 * Dialogue (M16 contract §13): the document format (problems with paths, TAE9039, the format
 * through the Asset registry), the flow rules (conditions, saturating effects, skipped nodes), and
 * the runtime headless: offline choices apply effects, lines advance after `bubbleS`, one session
 * per slot, the events, and online `ChooseDialogue` (the server's `next` wins; a refusal closes
 * the dialogue with a toast; plain choices advance locally).
 *
 * @module
 */

import { assert, assertEquals, assertRejects, assertThrows } from "@std/assert";
import { isToyArtError, validateData } from "@toyart/core";
import { GameActionError } from "@toyart/net";
import { createGame } from "../../create_game.ts";
import type { HeadlessGame } from "../../game.ts";
import { memoryContent } from "../../testing/memory_content.ts";
import { createFlags } from "../flags/flags_resource.ts";
import { createFlagsPlugin } from "../flags/flags_plugin.ts";
import { installFakeOnlineGame } from "../flags/fake_game_link.ts";
import { createInteractionPlugin } from "../interaction/interaction_plugin.ts";
import { promptEntityOf } from "../interaction/interaction_prompts.ts";
import { FakeUiDocument } from "../../../../ui/src/testing/fake_dom.ts";
import { DialogueSpeaker } from "../kit_components.ts";
import { resolveKitOptions } from "../kit_options.ts";
import { applyEffects, conditionsPass, resolveNode } from "./dialogue_flow.ts";
import { assertValidDialogue, dialogueProblems } from "./dialogue_format.ts";
import { dialogueJsonSchema } from "./dialogue_json_schema.ts";
import { createDialoguePlugin } from "./dialogue_plugin.ts";
import { startDialogue } from "./dialogue_runtime.ts";

/** Test JSON edited freely by path. */
// deno-lint-ignore no-explicit-any
type Loose = Record<string, any>;

const GARDENER = {
  type: "dialogue",
  formatVersion: 1,
  id: "dialogue.gardener",
  start: "hello",
  nodes: [
    {
      id: "hello",
      speakerKey: "npc.gardener",
      textKey: "dialogue.gardener.hello",
      choices: [
        {
          id: "help",
          textKey: "dialogue.gardener.help",
          next: "thanks",
          conditions: [{ flag: "metGardener", scope: "world", op: "eq", value: 0 }],
          effects: [{ flag: "metGardener", scope: "world", op: "set", value: 1 }],
        },
        { id: "bye", textKey: "dialogue.common.bye", next: null },
      ],
    },
    { id: "thanks", textKey: "dialogue.gardener.thanks", next: null },
  ],
} as const;

/** A copy of the gardener with `edit` applied to its JSON. */
function edited(edit: (document: Loose) => void): Record<string, unknown> {
  const copy = structuredClone(GARDENER) as unknown as Loose;
  edit(copy);
  return copy;
}

Deno.test("dialogueProblems accepts the contract example and reports problems by path", () => {
  assertEquals(dialogueProblems(GARDENER), []);
  const cases: [string, (d: Loose) => void, string][] = [
    ["duplicate node", (d) => d.nodes[1].id = "hello", "nodes[1].id"],
    ["unknown next", (d) => d.nodes[1].next = "nowhere", "nodes[1].next"],
    ["unknown start", (d) => d.start = "nowhere", "start"],
    ["choices and next", (d) => d.nodes[0].next = null, "nodes[0].next"],
    ["neither", (d) => delete d.nodes[1].next, "nodes[1].next"],
    [
      "bad op",
      (d) => d.nodes[0].choices[0].effects[0].op = "eq",
      "nodes[0].choices[0].effects[0].op",
    ],
    [
      "bad flag",
      (d) => d.nodes[0].choices[0].conditions[0].flag = "Bad",
      "nodes[0].choices[0].conditions[0].flag",
    ],
    ["unknown key", (d) => d.nodes[1].mood = "happy", "nodes[1].mood"],
    ["duplicate choice", (d) => d.nodes[0].choices[1].id = "help", "nodes[0].choices[1].id"],
    ["too many choices", (d) => {
      d.nodes[0].choices = Array.from(
        { length: 7 },
        (_, i) => ({ id: `c${i}`, textKey: "k", next: null }),
      );
    }, "nodes[0].choices"],
    ["too many nodes", (d) => {
      d.nodes = Array.from({ length: 65 }, (_, i) => ({ id: `n${i}`, textKey: "k", next: null }));
      d.start = "n0";
    }, "nodes"],
    [
      "fractional value",
      (d) => d.nodes[0].choices[0].effects[0].value = 1.5,
      "nodes[0].choices[0].effects[0].value",
    ],
  ];
  for (const [name, edit, path] of cases) {
    const paths = dialogueProblems(edited(edit)).map((problem) => problem.path);
    assert(paths.includes(path), `${name}: ${JSON.stringify(paths)}`);
  }
});

Deno.test("assertValidDialogue throws TAE9039 naming the path", () => {
  const error = assertThrows(() =>
    assertValidDialogue(edited((d) => d.nodes[1].next = "nowhere"), "dialogue.gardener")
  );
  assert(isToyArtError(error, "TAE9039"));
  assert(String((error as Error).message).includes("nodes[1].next"));
});

Deno.test("the JSON Schema describes the envelope, nodes and nullable next", () => {
  const schema = dialogueJsonSchema() as Loose;
  assertEquals(schema.$id, "dialogue.schema.json");
  assertEquals(schema.required, ["type", "formatVersion", "id", "start", "nodes"]);
  assertEquals(schema.properties.nodes.maxItems, 64);
});

Deno.test("conditions, saturating add and skipped nodes", () => {
  const flags = createFlags();
  flags.set("coins", 2147483640);
  applyEffects(flags, [{ flag: "coins", op: "add", value: 100 }, {
    flag: "met",
    op: "set",
    value: 3,
  }]);
  assertEquals([flags.get("coins"), flags.get("met")], [2147483647, 3]);
  assert(
    conditionsPass(flags, [{ flag: "met", op: "gte", value: 3 }, {
      flag: "x",
      op: "lte",
      value: 0,
    }]),
  );
  assert(!conditionsPass(flags, [{ flag: "met", op: "ne", value: 3 }]));
  assert(conditionsPass(null, [{ flag: "met", op: "eq", value: 0 }]));
  const document = assertValidDialogue(
    edited((d) => {
      d.nodes.unshift({
        id: "intro",
        textKey: "k",
        next: "hello",
        conditions: [{ flag: "met", op: "eq", value: 0 }],
      });
      d.start = "intro";
    }),
    "dialogue.gardener",
  );
  assertEquals(resolveNode(document, "intro", flags)?.id, "hello", "met is 3: intro is skipped");
  assertEquals(resolveNode(document, "intro", null)?.id, "intro");
  assertEquals(resolveNode(document, null, flags), null);
});

async function dialogueGame(documents: readonly Record<string, unknown>[] = [GARDENER]) {
  const content = await memoryContent(documents);
  const game = createGame({
    headless: true,
    assets: content.assets,
    plugins: [createFlagsPlugin(), createDialoguePlugin(resolveKitOptions())],
  });
  await game.start();
  return game;
}

/** Steps until `done` holds (at most `max` Ticks), letting promises settle between Ticks. */
async function stepUntil(game: HeadlessGame, done: () => boolean, max = 600): Promise<void> {
  for (let i = 0; i < max && !done(); i++) {
    game.step();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

Deno.test("offline: a choice applies its effects, the line holds bubbleS, then the dialogue ends", async () => {
  const game = await dialogueGame();
  try {
    const started = game.events.reader("dialogueStarted");
    const ended = game.events.reader("dialogueEnded");
    const session = await startDialogue(game.world, "dialogue.gardener" as never);
    assertEquals(session.node, "hello");
    assertEquals(
      await startDialogue(game.world, "dialogue.gardener" as never),
      session,
      "one per slot",
    );
    await session.choose("help");
    assertEquals(game.world.resource("flags").get("metGardener"), 1);
    assertEquals(session.node, "thanks");
    game.step();
    assertEquals(started.read().map((event) => event.dialogue), ["dialogue.gardener"]);
    const tickRate = game.time.tickRate;
    game.step(tickRate * 3 - 3);
    assertEquals(ended.read().length, 0, "still holding the line");
    let last = "";
    void session.closed.then((node) => last = node);
    await stepUntil(game, () => last !== "", 10);
    assertEquals(last, "thanks");
    game.step();
    assertEquals(ended.read().map((event) => event.node), ["thanks"]);

    const again = await startDialogue(game.world, "dialogue.gardener" as never);
    assert(again !== session, "a new session after the first ended");
    const error = await assertRejects(() => again.choose("help"));
    assert(isToyArtError(error, "TAE9039"), "help's condition fails now");
    await again.choose("bye");
    assertEquals(await again.closed, "hello");
  } finally {
    game.stop();
  }
});

Deno.test("startDialogue rejects an invalid document with TAE9039", async () => {
  const broken = { ...GARDENER, id: "dialogue.broken", start: "nowhere" };
  const game = await dialogueGame([broken]);
  try {
    const error = await assertRejects(() => startDialogue(game.world, "dialogue.broken" as never));
    assert(isToyArtError(error, "TAE9039") && String((error as Error).message).includes("start"));
  } finally {
    game.stop();
  }
});

Deno.test("online: choices with effects ask ChooseDialogue; a refusal closes with a toast", async () => {
  const game = await dialogueGame();
  try {
    const fake = installFakeOnlineGame(game.world, game);
    fake.setOnline(true);
    fake.answer("ChooseDialogue", () => ({ next: "thanks" }));
    const session = await startDialogue(game.world, "dialogue.gardener" as never, { slot: 0 });
    await session.choose("help");
    assertEquals(fake.calls.map((call) => call.action), ["ChooseDialogue"]);
    assertEquals(fake.calls[0].request, {
      dialogue: "dialogue.gardener",
      node: "hello",
      choice: "help",
      speakerNetId: 0,
    });
    assertEquals(session.node, "thanks");
    session.close();

    const plain = await startDialogue(game.world, "dialogue.gardener" as never);
    await plain.choose("bye");
    assertEquals(fake.calls.length, 1, "a choice without effects or conditions advances locally");
    assertEquals(await plain.closed, "hello");

    fake.answer("ChooseDialogue", () => {
      throw new GameActionError(
        "ChooseDialogue",
        { code: "TAE8971", key: "engine.kit.conditionsFailed", params: {} } as never,
      );
    });
    const refused = await startDialogue(game.world, "dialogue.gardener" as never);
    const toasts = game.ui.toasts.count;
    await assertRejects(() => refused.choose("help"));
    assertEquals(await refused.closed, "hello");
    assertEquals(game.ui.toasts.count, toasts + 1);
  } finally {
    game.stop();
  }
});

Deno.test("interacted with a dialogueSpeaker starts its dialogue for that slot", async () => {
  assertEquals(
    validateData(DialogueSpeaker.fields, { dialogue: "dialogue.gardener", bubbleS: 1 }),
    [],
  );
  const content = await memoryContent([GARDENER]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    plugins: [
      createFlagsPlugin(),
      createInteractionPlugin(resolveKitOptions()),
      createDialoguePlugin(resolveKitOptions()),
    ],
  });
  await game.start();
  try {
    const speaker = game.world.spawn({
      transform: {},
      dialogueSpeaker: { dialogue: "dialogue.gardener", bubbleS: 1 },
    } as never);
    game.world.flush();
    const started = game.events.reader("dialogueStarted");
    game.world.events.emit("interacted", { entity: speaker.id, actor: speaker.id, slot: 0 });
    await stepUntil(game, () => started.read().length > 0, 20);
    const session = await startDialogue(game.world, "dialogue.gardener" as never);
    assertEquals([session.node, session.slot], ["hello", 0], "the open session of slot 0");
  } finally {
    game.stop();
  }
});

Deno.test("the press that closes a speaker's last line does not start the dialogue again", async () => {
  const oneLine = {
    type: "dialogue",
    formatVersion: 1,
    id: "dialogue.hi",
    start: "hi",
    nodes: [{ id: "hi", textKey: "dialogue.hi", next: null }],
  };
  const content = await memoryContent([oneLine]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    plugins: [
      createFlagsPlugin(),
      createInteractionPlugin(resolveKitOptions()),
      createDialoguePlugin(resolveKitOptions()),
    ],
  });
  await game.start();
  try {
    game.world.spawn({ transform: {}, playerInput: { slot: 0 } } as never);
    game.world.spawn({
      transform: { position: { x: 1, y: 0, z: 0 } },
      interactable: {},
      dialogueSpeaker: { dialogue: "dialogue.hi", bubbleS: 60 },
    } as never);
    game.world.flush();
    const started = game.events.reader("dialogueStarted");
    const ended = game.events.reader("dialogueEnded");
    let starts = 0;
    let ends = 0;
    const count = () => {
      starts += started.read().length;
      ends += ended.read().length;
    };
    game.step(1); // focus the speaker
    game.input.press("interact", { ticks: 1 });
    await stepUntil(game, () => (count(), starts > 0), 20);
    assertEquals(starts, 1, "the first press starts it");
    await stepUntil(game, () => false, 3);
    game.input.press("interact", { ticks: 1 });
    await stepUntil(game, () => (count(), ends > 0), 20);
    await stepUntil(game, () => (count(), false), 10);
    assertEquals([starts, ends], [1, 1], "the closing press ends it and starts nothing");
  } finally {
    game.stop();
  }
});

Deno.test("the talking slot's prompt hides while its dialogue runs and returns after it ends", async () => {
  const oneLine = {
    type: "dialogue",
    formatVersion: 1,
    id: "dialogue.hi",
    start: "hi",
    nodes: [{ id: "hi", textKey: "dialogue.hi", next: null }],
  };
  const content = await memoryContent([oneLine]);
  const game = createGame({
    headless: true,
    assets: content.assets,
    ui: { document: new FakeUiDocument() },
    plugins: [
      createFlagsPlugin(),
      createInteractionPlugin(resolveKitOptions()),
      createDialoguePlugin(resolveKitOptions()),
    ],
  });
  await game.start();
  try {
    game.world.spawn({ transform: {}, playerInput: { slot: 0 } } as never);
    const speaker = game.world.spawn({
      transform: { position: { x: 1, y: 0, z: 0 } },
      interactable: {},
      dialogueSpeaker: { dialogue: "dialogue.hi", bubbleS: 0.2 },
    } as never);
    game.world.flush();
    const started = game.events.reader("dialogueStarted");
    const ended = game.events.reader("dialogueEnded");
    game.step(1);
    assertEquals(promptEntityOf(game.world, 0), speaker.id, "focused: the prompt shows");
    game.input.press("interact", { ticks: 1 });
    await stepUntil(game, () => started.read().length > 0, 20);
    game.step(1);
    assertEquals(promptEntityOf(game.world, 0), null, "hidden under the speech bubble");
    game.input.press("interact", { ticks: 1 }); // reveals the typing bubble
    await stepUntil(game, () => false, 3);
    game.input.press("interact", { ticks: 1 }); // closes the line
    let ends = 0;
    await stepUntil(game, () => (ends += ended.read().length) > 0, 20);
    assertEquals(ends, 1, "the press ended the dialogue");
    game.step(1);
    assertEquals(promptEntityOf(game.world, 0), speaker.id, "back once the dialogue ended");
  } finally {
    game.stop();
  }
});
