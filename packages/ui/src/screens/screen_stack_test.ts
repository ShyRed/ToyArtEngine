/**
 * The Screen Stack (UI-11, A11Y-06, M05 contract §11.1–§11.3, I12): Binding Contexts and Tick
 * Holds, the backdrop and `inert`, accessible roots, transitions and `closed`, the queue before
 * attach, replace/clear/onResume, host.ui disposal and the pointer-lock exit. Focus rules are in
 * `screen_focus_test.ts`, the error cases in `screen_errors_test.ts`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { Bound } from "../bindings/bound.ts";
import type { FakeUiDocument, FakeUiElement } from "../testing/fake_dom.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { defineScreen } from "./define_screen.ts";
import { buttonList, createScreenTestUi, focusedId, screenRoot } from "./screen_test_support.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";

const pause = defineScreen({
  name: "pause",
  doc: "Test pause menu.",
  holdTicks: true,
  mount(host) {
    const title = host.ui.document!.createElement("h1");
    title.setAttribute("data-toy-screen-title", "");
    title.setAttribute("data-toy-text", "menu.paused");
    host.element.append(title);
    host.focusGroup(buttonList(host, ["resume", "options", "quit"]));
  },
});

const options = defineScreen({
  name: "options",
  doc: "Test options menu.",
  labelKey: "menu.language",
  mount(host) {
    buttonList(host, ["back"]);
  },
});

const layer = (document: FakeUiDocument, name: string) =>
  document.querySelectorAll(`[data-toy-layer="${name}"]`)[0];

Deno.test("push takes the Binding Context and the Tick Hold at once; pop releases both", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui } = test;
    const before = ui.screens.version;
    ui.screens.push(pause);
    assertEquals(ui.screens.names, ["pause"]);
    assertEquals(ui.screens.top, "pause");
    assert(ui.screens.isOpen("pause"));
    assert(ui.screens.version > before);
    assertEquals(game.input.contexts.stack, ["gameplay", "menu"]);
    assertEquals(game.world.resource("time").holds, ["ui.screen:pause"]);
    ui.screens.pop();
    assertEquals(ui.screens.names, []);
    assertEquals(ui.screens.top, null);
    assertEquals(game.input.contexts.stack, ["gameplay"]);
    assertEquals(game.world.resource("time").holds, []);
    ui.screens.pop(); // no-op on an empty stack
  } finally {
    test.game.stop();
  }
});

Deno.test("context null pushes no Binding Context; a modal Screen still makes the layers inert", () => {
  const test = createScreenTestUi();
  try {
    const hudLike = defineScreen({
      name: "demo.hudLike",
      doc: "No context.",
      context: null,
      mount: (host) => void buttonList(host, ["ok"]),
    });
    test.ui.screens.push(hudLike);
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
    assertEquals(test.game.world.resource("time").holds, []);
    assert(layer(test.document, "hud").inert);
  } finally {
    test.game.stop();
  }
});

Deno.test("a modal root is an accessible dialog over a backdrop; lower layers and Screens are inert", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    ui.screens.push(pause);
    const root = screenRoot(document, "pause")!;
    assertEquals(root.tagName, "SECTION");
    assertEquals(root.getAttribute("role"), "dialog");
    assertEquals(root.getAttribute("aria-modal"), "true");
    assert(root.classList.contains("toy-screen") && root.classList.contains("toy-panel"));
    const title = root.querySelector("[data-toy-screen-title]")!;
    assert(title.id !== "");
    assertEquals(root.getAttribute("aria-labelledby"), title.id);
    assertEquals(title.textContent, "Paused");
    const slot = ui.slot("modal") as FakeUiElement;
    const siblings = slot.children;
    assertEquals(
      siblings.indexOf(root) - 1,
      siblings.findIndex((el) => el.matches(".toy-backdrop")),
    );
    for (const name of ["world", "hud", "touch"]) assert(layer(document, name).inert, name);
    for (const name of ["toast", "dev", "modal"]) assert(!layer(document, name).inert, name);
    assertEquals(
      document.querySelectorAll("[tabindex]").filter((el) => el.tabIndex > 0).length,
      0,
      "no positive tabindex",
    );

    ui.screens.push(options);
    const optionsRoot = screenRoot(document, "options")!;
    assertEquals(optionsRoot.getAttribute("aria-label"), "Language", "labelKey names the root");
    assert(root.inert, "the lower Screen is inert");
    assert(!optionsRoot.inert);
    ui.screens.pop();
    assert(!root.inert, "the Screen below is live again");
    ui.screens.pop();
    for (const name of ["world", "hud", "touch"]) assert(!layer(document, name).inert, name);
    assertEquals(
      slot.querySelectorAll(".toy-backdrop").length,
      0,
      "backdrops leave with their Screens",
    );
  } finally {
    test.game.stop();
  }
});

Deno.test("transitions: entering, active in the next flush, leaving, removed one flush after close", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    const handle = ui.screens.push(pause);
    const root = screenRoot(document, "pause")!;
    assertEquals(root.getAttribute("data-toy-state"), "entering");
    game.step(1);
    assertEquals(root.getAttribute("data-toy-state"), "active");
    handle.close("resumed");
    assertEquals(root.getAttribute("data-toy-state"), "leaving");
    assert(root.isConnected, "the root stays for its leave transition");
    assert(root.inert, "a leaving root takes no input");
    assertEquals(
      game.input.contexts.stack,
      ["gameplay"],
      "contexts change at close, not at the end",
    );
    game.step(1);
    assert(!root.isConnected, "a fake root has no animations: removed in the next flush");
    assertEquals(await handle.closed, "resumed");
    handle.close("again"); // idempotent
  } finally {
    test.game.stop();
  }
});

Deno.test("push before attach queues the root (context and hold at once); attachOverlay builds it", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    const internal = uiRuntimeInternal(ui);
    internal.detachOverlay();
    ui.screens.push(pause);
    assertEquals(ui.screens.names, ["pause"]);
    assertEquals(game.input.contexts.stack, ["gameplay", "menu"]);
    assertEquals(game.world.resource("time").holds, ["ui.screen:pause"]);
    assertEquals(screenRoot(document, "pause"), null);
    const root = document.createElement("div");
    root.setAttribute("data-toyart-overlay", "");
    document.body.append(root);
    internal.attachOverlay(root, null);
    const screen = screenRoot(document, "pause")!;
    assert(root.contains(screen));
    assertEquals(focusedId(document), "resume", "the attached top Screen takes focus");
  } finally {
    test.game.stop();
  }
});

Deno.test("headless without a document a Screen stays queued; its context and hold still apply", async () => {
  const test = createTestUi({ document: null });
  try {
    const handle = test.ui.screens.push(pause);
    assertEquals(test.game.input.contexts.stack, ["gameplay", "menu"]);
    assertEquals(test.game.world.resource("time").holds, ["ui.screen:pause"]);
    test.game.step(1);
    test.ui.screens.pop();
    assertEquals(test.game.input.contexts.stack, ["gameplay"]);
    assertEquals(await handle.closed, undefined, "a queued Screen resolves at once");
  } finally {
    test.game.stop();
  }
});

Deno.test("replace swaps the top without exposing the one below; clear pops everything", async () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    let resumed = 0;
    const base = defineScreen({
      name: "base",
      doc: "Bottom Screen.",
      mount(host) {
        buttonList(host, ["baseItem"]);
        return { onResume: () => void resumed++ };
      },
    });
    ui.screens.push(base);
    ui.screens.push(pause);
    const contextsBefore = game.input.contexts.stack.length;
    const replaced = ui.screens.replace(options, undefined);
    assertEquals(ui.screens.names, ["base", "options"]);
    assertEquals(resumed, 0, "replace never resumes the Screen below");
    assertEquals(game.input.contexts.stack.length, contextsBefore);
    assertEquals(game.world.resource("time").holds, [], "the replaced Screen's hold is gone");
    assertEquals(focusedId(document), "back");
    ui.screens.pop();
    assertEquals(resumed, 1, "onResume after the Screen above closed");
    ui.screens.push(pause);
    ui.screens.clear();
    assertEquals(ui.screens.names, []);
    assertEquals(game.input.contexts.stack, ["gameplay"]);
    assertEquals(resumed, 1, "clear resumes nobody");
    game.step(1);
    assertEquals(await replaced.closed, undefined);
    assertEquals(document.querySelectorAll(".toy-screen").length, 0);
  } finally {
    test.game.stop();
  }
});

Deno.test("Bound Values made through host.ui are disposed with the Screen; view.dispose runs", () => {
  const test = createScreenTestUi();
  try {
    let bound: Bound<number> | null = null;
    let disposed = 0;
    const screen = defineScreen({
      name: "bound",
      doc: "Binds through host.ui.",
      mount(host) {
        buttonList(host, ["ok"]);
        bound = host.ui.bind(() => 1);
        return { dispose: () => void disposed++ };
      },
    });
    const handle = test.ui.screens.push(screen);
    assert(!bound!.disposed);
    handle.close();
    test.game.step(1);
    assert(bound!.disposed);
    assertEquals(disposed, 1);
  } finally {
    test.game.stop();
  }
});

Deno.test("a modal push exits pointer lock only when this Game holds it", () => {
  const test = createScreenTestUi();
  try {
    const { ui, document } = test;
    const inside = layer(document, "world");
    document.pointerLockElement = inside;
    ui.screens.push(pause);
    assertEquals(document.exitPointerLockCalls, 1);
    ui.screens.pop();
    const otherPane = document.createElement("canvas");
    document.body.append(otherPane);
    document.pointerLockElement = otherPane;
    ui.screens.push(pause);
    assertEquals(document.exitPointerLockCalls, 1, "another pane keeps its lock");
  } finally {
    test.game.stop();
  }
});

Deno.test("transitions: the enter animation's animationend does not skip the leave animation", () => {
  const test = createScreenTestUi();
  try {
    const { game, ui, document } = test;
    const handle = ui.screens.push(pause);
    const root = screenRoot(document, "pause")!;
    // A browser root: it has animations, and the enter animation (toy-pop-in) ends on it.
    (root as unknown as { getAnimations(): unknown[] }).getAnimations = () => [];
    root.dispatch("animationend", { animationName: "toy-pop-in" });
    game.step(20);
    handle.close();
    game.step(1);
    assert(root.isConnected, "the leave animation plays");
    root.dispatch("animationend", { animationName: "toy-pop-out" });
    game.step(1);
    assert(!root.isConnected, "removed once the leave animation ended");
  } finally {
    test.game.stop();
  }
});
