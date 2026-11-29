/**
 * I4 (M05 §1, §19.3): UI never changes simulation state. Two headless Games run the same Level and
 * the same scripted input for 300 Ticks; one of them has 200 live Bound Values (selectors over
 * Components, Resources, a Query and input, with watchers and DOM writers on the fake document) and
 * an open HUD. Their State Hashes are equal after every Tick.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, defineLevel, type HeadlessGame } from "../mod.ts";
import { FakeUiDocument } from "../../ui/src/testing/fake_dom.ts";
import { engineTestPlugin } from "./testing/engine_test_plugin.ts";
import { GROUND, platformerPlayer } from "./testing/test_levels.ts";

const level = defineLevel({
  name: "uiHash",
  entities: [
    GROUND,
    platformerPlayer(0),
    { name: { value: "mover" }, transform: {}, engineTestMover: { speed: 2, label: "m" } },
  ],
});

/** Starts a headless Game on the Level, with the fake document when `withUi`. */
async function startGame(withUi: boolean): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    seed: 7,
    level,
    plugins: [engineTestPlugin],
    ...(withUi ? { ui: { document: new FakeUiDocument() } } : {}),
  });
  await game.start();
  return game;
}

/** 200 live Bound Values with watchers and writers that read the whole World. */
function bindEverything(game: HeadlessGame): void {
  const ui = game.ui;
  const document = ui.document!;
  let watcherCalls = 0;
  for (let i = 0; i < 50; i++) {
    const bound = ui.bind((world) => world.resource("engineTestCounter").moved + i);
    bound.watch(() => void watcherCalls++);
  }
  for (let i = 0; i < 50; i++) {
    const text = document.createTextNode("");
    ui.text(text, (world) => world.resource("time").tick + i);
  }
  for (let i = 0; i < 50; i++) {
    ui.bind({ with: ["transform", "engineTestMover"] }, (query) => {
      let sum = 0;
      for (const entity of query) sum += entity.transform.position.x;
      return sum + i;
    }).watch(() => void watcherCalls++);
  }
  for (let i = 0; i < 50; i++) {
    const element = document.createElement("span");
    ui.mount("top-left", element);
    ui.toggleClass(element, "is-moving", () => game.input.held("jump") || i < 0);
  }
}

Deno.test("I4: 200 live Bound Values leave the State Hash of every Tick unchanged", async () => {
  const plain = await startGame(false);
  const bound = await startGame(true);
  try {
    bindEverything(bound);
    for (let tick = 0; tick < 300; tick++) {
      for (const game of [plain, bound]) {
        if (tick === 60) game.input.press("jump", { ticks: 30 });
        if (tick === 120) game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
        game.step(1);
      }
      assertEquals(
        bound.stateHash(),
        plain.stateHash(),
        `State Hash differs after Tick ${tick + 1}`,
      );
    }
    assertEquals(bound.ui.flushes, 300, "the UI really flushed every Frame");
  } finally {
    plain.stop();
    bound.stop();
  }
});
