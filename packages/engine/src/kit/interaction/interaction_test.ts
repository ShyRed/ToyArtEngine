/**
 * Interactables (M16 contract §4): the focus per slot (nearest enabled in range, ties to the lower
 * id), `interacted` on the Action press, `once`, Remote Characters never focusing, and the prompts
 * on a fake document (anchored Glyph and verb, hidden while the slot's Screen is open).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { defineScreen } from "@toyart/ui";
import { FakeUiDocument } from "../../../../ui/src/testing/fake_dom.ts";
import { kitPlugins } from "../kit_plugin.ts";
import { capture, goOnline, kitGame } from "../combat/kit_test_support.ts";
import { PROMPT_CLASS, promptEntityOf } from "./interaction_prompts.ts";

function interactionGame(options: Parameters<typeof kitGame>[1] = {}) {
  return kitGame([kitPlugins.interaction()], options);
}

Deno.test("each slot focuses the nearest enabled interactable in range", () => {
  const game = interactionGame();
  try {
    const world = game.world;
    const hero = world.spawn({ transform: {}, playerInput: { slot: 0 } });
    const far = world.spawn({ transform: { position: { x: 3, y: 0, z: 0 } }, interactable: {} });
    const near = world.spawn({ transform: { position: { x: 1, y: 0, z: 0 } }, interactable: {} });
    const tie = world.spawn({ transform: { position: { x: -1, y: 0, z: 0 } }, interactable: {} });
    const off = world.spawn({
      transform: { position: { x: 0.5, y: 0, z: 0 } },
      interactable: { enabled: false },
    });
    void off;
    game.step(1);
    const focus = world.resource("interactionFocus");
    assertEquals(focus.focus(0), near.id, "ties go to the lower id");
    assert(tie.id > near.id);
    hero.transform.position.x = 3;
    game.step(1);
    assertEquals(focus.focus(0), far.id);
    hero.transform.position.x = 10;
    game.step(1);
    assertEquals(focus.focus(0), null, "nothing in range");
    assertEquals(focus.focus(1), null);
  } finally {
    game.stop();
  }
});

Deno.test("pressing the Action emits interacted once; a once interactable turns off", () => {
  const game = interactionGame();
  try {
    const world = game.world;
    const hero = world.spawn({ transform: {}, playerInput: { slot: 0 } });
    const chest = world.spawn({
      transform: { position: { x: 1, y: 0, z: 0 } },
      interactable: { once: true },
    });
    const used = capture(game, "interacted");
    game.step(1);
    game.input.press("interact", { ticks: 3 });
    game.step(3);
    assertEquals(used.poll(), [{ entity: chest.id, actor: hero.id, slot: 0 }]);
    assertEquals(chest.interactable.enabled, false);
    game.step(1);
    assertEquals(world.resource("interactionFocus").focus(0), null);
  } finally {
    game.stop();
  }
});

Deno.test("online, a Remote Player Character never focuses", () => {
  const game = interactionGame();
  try {
    goOnline(game);
    game.world.spawn({
      transform: {},
      playerInput: { slot: 0 },
      networked: {},
      netEntity: { netId: 2, owner: 2 },
      netRemote: {},
    });
    game.world.spawn({ transform: { position: { x: 1, y: 0, z: 0 } }, interactable: {} });
    game.step(1);
    assertEquals(game.world.resource("interactionFocus").focus(0), null);
  } finally {
    game.stop();
  }
});

const menu = defineScreen({
  name: "kitTestMenu",
  doc: "A Screen for the prompt test.",
  mount() {},
});

Deno.test("the focused slot shows an anchored prompt, hidden while its Screen is open", async () => {
  const game = interactionGame({ ui: { document: new FakeUiDocument() } });
  await game.start();
  try {
    const world = game.world;
    world.spawn({ transform: {}, playerInput: { slot: 0 } });
    const sign = world.spawn({
      transform: { position: { x: 1, y: 0, z: 0 } },
      interactable: { promptKey: "engine.kit.prompt.talk" },
    });
    game.step(1);
    assertEquals(promptEntityOf(world, 0), sign.id);
    const element = game.ui.document!.querySelectorAll(`.${PROMPT_CLASS}`)[0];
    assert(element !== null, "the prompt is in the Overlay");
    const glyph = element.querySelector("toy-glyph")!;
    assertEquals(glyph.getAttribute("action"), "interact");
    assertEquals(glyph.getAttribute("player"), "0");
    const verb = element.querySelector(`.${PROMPT_CLASS}__verb`)!;
    assertEquals(verb.getAttribute("data-toy-text"), "engine.kit.prompt.talk");
    assert((verb.textContent ?? "").length > 0, "localized");
    game.ui.screens.push(menu);
    game.step(1);
    assertEquals(promptEntityOf(world, 0), null, "hidden while the slot's Screen is open");
    game.ui.screens.pop();
    game.step(1);
    assertEquals(promptEntityOf(world, 0), sign.id);
  } finally {
    game.stop();
  }
});
