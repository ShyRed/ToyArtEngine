/**
 * Dialogs (UI-06, M05 contract §12.1): the Promise resolves with the chosen action id once the
 * Screen closed, the first non-danger action is focused and is the default cancel (Enter on a
 * fresh [Delete, Cancel] cancels, Back on [Cancel, Delete] returns "cancel"), `ui.confirm`
 * focuses No, the accessible structure, localized labels and arguments, and TAE9405.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { createScreenTestUi, pressFor, screenRoot } from "../screens/screen_test_support.ts";

const button = (document: { querySelectorAll(s: string): FakeUiElement[] }, id: string) =>
  document.querySelectorAll(`[data-toy-action="${id}"]`)[0];

Deno.test("a click resolves the dialog with the action id one Frame later (closed)", async () => {
  const test = createScreenTestUi();
  try {
    const chosen = test.ui.dialog({
      title: "Save?",
      body: "Your toys stay where they are.",
      actions: [{ id: "save", label: "Save", kind: "primary" }, { id: "skip", label: "Skip" }],
    });
    assertEquals(test.ui.screens.names, ["uiDialog"]);
    assertEquals(test.game.input.contexts.stack, ["gameplay", "menu"]);
    assertEquals(test.game.world.resource("time").holds, [], "dialogs never hold Ticks");
    button(test.document, "skip").click();
    test.game.step(1);
    assertEquals(await chosen, "skip");
    assertEquals(test.ui.screens.names, []);
  } finally {
    test.game.stop();
  }
});

Deno.test("Enter on a fresh [Delete (danger), Cancel] dialog cancels", async () => {
  const test = createScreenTestUi();
  try {
    const chosen = test.ui.dialog({
      titleKey: "menu.quit",
      actions: [{ id: "delete", label: "Delete", kind: "danger" }, {
        id: "cancel",
        label: "Cancel",
      }],
    });
    assertEquals(test.document.activeElement, button(test.document, "cancel"));
    pressFor(test, "menuConfirm");
    assertEquals(await chosen, "cancel");
  } finally {
    test.game.stop();
  }
});

Deno.test("Back on [Cancel, Delete] returns the first non-danger action; cancelId overrides it", async () => {
  const test = createScreenTestUi();
  try {
    const first = test.ui.dialog({
      title: "Delete the save?",
      actions: [{ id: "cancel", label: "Cancel" }, {
        id: "delete",
        label: "Delete",
        kind: "danger",
      }],
    });
    pressFor(test, "menuBack");
    assertEquals(await first, "cancel");
    const second = test.ui.dialog({
      title: "Really?",
      actions: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      cancelId: "b",
    });
    test.ui.screens.pop(); // popped from outside: the cancel id as well
    test.game.step(1);
    assertEquals(await second, "b");
  } finally {
    test.game.stop();
  }
});

Deno.test("the dialog is an accessible Screen: named by its title, body text, buttons in a list", () => {
  const test = createScreenTestUi();
  try {
    test.ui.dialog({
      titleKey: "hud.parts",
      bodyKey: "menu.resume",
      args: { count: 2, max: 11 },
      actions: [{ id: "ok", labelKey: "menu.resume", kind: "primary" }],
    });
    test.game.step(1);
    const root = screenRoot(test.document, "uiDialog")!;
    const title = root.querySelector("h2")!;
    assertEquals(root.getAttribute("role"), "dialog");
    assertEquals(root.getAttribute("aria-labelledby"), title.id);
    assertEquals(title.textContent, "2 parts of 11");
    const body = root.querySelector("p")!;
    assertEquals(body.textContent, "Resume");
    assertEquals(root.getAttribute("aria-describedby"), body.id, "the body describes the dialog");
    assert(body.id !== "");
    const ok = button(test.document, "ok");
    assertEquals(ok.getAttribute("type"), "button");
    assertEquals(ok.textContent, "Resume");
    assertEquals(ok.parentElement!.tagName, "LI");
    assertEquals(ok.parentElement!.parentElement!.getAttribute("role"), "list");
    assertEquals(ok.classList.contains("toy-button--primary"), true);
  } finally {
    test.game.stop();
  }
});

Deno.test("confirm focuses No (the cancel); Back resolves false, Yes resolves true, labels localize", async () => {
  const test = createScreenTestUi();
  try {
    test.ui.localization.setLocale("de");
    const first = test.ui.confirm({ titleKey: "menu.quit" });
    const no = button(test.document, "no");
    assertEquals(test.document.activeElement, no);
    assertEquals([no.textContent, button(test.document, "yes").textContent], ["Nein", "Ja"]);
    pressFor(test, "menuBack");
    assertEquals(await first, false);
    const second = test.ui.confirm({ title: "Sure?" });
    button(test.document, "yes").click();
    test.game.step(1);
    assertEquals(await second, true);
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9405: 0 or 4 actions, only danger actions without cancelId, label and labelKey both", () => {
  const test = createScreenTestUi();
  try {
    const bad = [
      { actions: [] },
      { actions: ["a", "b", "c", "d"].map((id) => ({ id, label: id })) },
      { actions: [{ id: "x", label: "X", kind: "danger" as const }] },
      { actions: [{ id: "y", label: "Y", labelKey: "menu.resume" }] },
      { actions: [{ id: "z", label: "Z" }], cancelId: "missing" },
    ];
    for (const options of bad) assertThrows(() => test.ui.dialog(options), Error, "TAE9405");
    assertEquals(test.ui.screens.names, []);
    const allDanger = test.ui.dialog({
      title: "Wipe?",
      actions: [{ id: "wipe", label: "Wipe", kind: "danger" }],
      cancelId: "wipe",
    });
    assertEquals(test.ui.screens.names, ["uiDialog"], "danger-only is fine with a cancelId");
    void allDanger;
  } finally {
    test.game.stop();
  }
});
