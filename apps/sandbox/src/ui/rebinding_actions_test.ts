/**
 * The sandbox Controls Screen's logic (M05 contract §16.6, INP-07, exit criterion 3): one `part`
 * rebind of `move`, the `move` gamepad Choice Stepper's rebind, a refused conflict and its swap,
 * capture through the real keyboard adapter, and the cell and conflict texts.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  createGame,
  type HeadlessGame,
  isToyArtError,
  setLogLevel,
  type StringTableDocument,
} from "@toyart/engine";
import { attachDevices } from "@toyart/input";
import { FakeCanvas, FakeEventTarget } from "../../../../packages/input/src/testing/fakes.ts";
import {
  applyRebind,
  captureRebind,
  cellLabel,
  conflictText,
  moveGamepadChoice,
  partKey,
  setMoveGamepad,
} from "./rebinding_actions.ts";

setLogLevel("physics", "error");

const sandboxEnglish = JSON.parse(
  await Deno.readTextFile(new URL("../../content/strings/en.strings.json", import.meta.url)),
) as StringTableDocument;

function withGame(run: (game: HeadlessGame) => void | Promise<void>): () => Promise<void> {
  return async () => {
    const game = createGame({ headless: true });
    game.ui.localization.addTable(sandboxEnglish);
    try {
      await run(game);
    } finally {
      game.stop();
    }
  };
}

Deno.test(
  "a part rebind replaces one key of the move composite",
  withGame((game) => {
    const input = game.input;
    assertEquals(partKey(input.bindings.of("move"), "up"), "KeyW");
    const outcome = applyRebind(
      input,
      { target: "move", device: "keyboardMouse", part: "up" },
      "KeyI",
    );
    assertEquals(outcome, { kind: "applied" });
    const move = input.bindings.of("move");
    assertEquals(
      ["up", "down", "left", "right"].map((part) => partKey(move, part as "up")),
      ["KeyI", "KeyS", "KeyA", "KeyD"],
    );
  }),
);

Deno.test(
  "the move gamepad stepper switches between the left stick and the D-pad",
  withGame((game) => {
    const input = game.input;
    assertEquals(moveGamepadChoice(input), "Gamepad.LeftStick");
    setMoveGamepad(input, "Gamepad.DPad");
    assertEquals(moveGamepadChoice(input), "Gamepad.DPad");
    setMoveGamepad(input, "Gamepad.LeftStick");
    assertEquals(moveGamepadChoice(input), "Gamepad.LeftStick");
  }),
);

Deno.test(
  "KeyE on jump is refused with a conflict naming interact; swap exchanges the keys",
  withGame((game) => {
    const input = game.input;
    const request = { target: "jump", device: "keyboardMouse" } as const;
    const outcome = applyRebind(input, request, "KeyE");
    assertEquals(outcome.kind, "conflict");
    if (outcome.kind !== "conflict") return;
    assertEquals(outcome.conflicts[0].target, "interact");
    assertEquals(input.bindings.of("jump")[0], "Space", "refuse changes nothing");
    assertEquals(conflictText(game.ui, outcome.conflicts[0]), "E is already used by Interact.");
    assertEquals(applyRebind(input, request, "KeyE", "swap"), { kind: "applied" });
    assertEquals(input.bindings.glyphControl("jump", "keyboardMouse"), "KeyE");
    assertEquals(input.bindings.glyphControl("interact", "keyboardMouse"), "Space");
  }),
);

Deno.test(
  "a cell's accessible name is '<Action>, <device>: <control>'",
  withGame((game) => {
    assertEquals(
      cellLabel(game.ui, game.input, { target: "jump", device: "keyboardMouse" }),
      "Jump, keyboard: Space",
    );
    assertEquals(
      cellLabel(game.ui, game.input, { target: "move", device: "keyboardMouse", part: "left" }),
      "Move left, keyboard: A",
    );
  }),
);

Deno.test(
  "captureRebind binds the next key pressed on the keyboard; Escape cancels",
  withGame(async (game) => {
    const keyboard = new FakeEventTarget();
    const detach = attachDevices(game.world, {
      keyboard,
      pointer: new FakeCanvas(),
      overlay: null,
      getGamepads: () => [],
      isTouchDevice: false,
    });
    try {
      const request = { target: "jump", device: "keyboardMouse" } as const;
      const pending = captureRebind(game.input, request);
      keyboard.dispatch("keydown", { code: "KeyK" });
      assertEquals(await pending, { kind: "applied" });
      assertEquals(game.input.bindings.of("jump")[0], "KeyK");
      keyboard.dispatch("keyup", { code: "KeyK" });
      const cancelled = captureRebind(game.input, request);
      keyboard.dispatch("keydown", { code: "Escape" });
      assertEquals(await cancelled, { kind: "cancelled" });
      assertEquals(game.input.bindings.of("jump")[0], "KeyK");
    } finally {
      detach();
    }
  }),
);

Deno.test(
  "applyRebind treats only TAE3016 as cancelled; other errors reach the caller",
  withGame((game) => {
    const input = game.input;
    const part = { target: "move", device: "keyboardMouse", part: "up" } as const;
    assertEquals(applyRebind(input, part, "Mouse.Left"), { kind: "cancelled" }, "TAE3016");
    const error = assertThrows(() =>
      applyRebind(input, { target: "jumpp" as "jump", device: "keyboardMouse" }, "KeyJ")
    );
    assert(isToyArtError(error) && error.code !== "TAE3016");
  }),
);
