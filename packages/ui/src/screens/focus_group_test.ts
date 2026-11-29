/**
 * Focus groups (UI-10, M05 contract §11.4): items by the default selector without nested
 * `[data-toy-focusable]` children or hidden items, roving tabindex, the index following clicks and
 * Tab (focusin), moves per orientation (vertical, horizontal, grid by columns), wrap defaults
 * (only for a Screen's only non-grid group), the preset start item, re-querying after a change,
 * and the implicit group of a Screen without groups.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FakeUiDocument, FakeUiElement } from "../testing/fake_dom.ts";
import { defineScreen, type ScreenHost } from "./define_screen.ts";
import type { FocusGroup, FocusGroupOptions } from "./focus_group.ts";
import { buttonList, createScreenTestUi, focusedId } from "./screen_test_support.ts";

/** Pushes a Screen built by `build` and returns the groups it declared. */
function screenWith(
  build: (
    host: ScreenHost<void>,
    group: (c: FakeUiElement, o?: FocusGroupOptions) => FocusGroup,
  ) => void,
) {
  const test = createScreenTestUi();
  const groups: FocusGroup[] = [];
  test.ui.screens.push(defineScreen({
    name: "groups",
    doc: "Focus group test Screen.",
    mount(host) {
      build(host, (container, options) => {
        const group = host.focusGroup(container, options);
        groups.push(group);
        return group;
      });
    },
  }));
  return { test, groups };
}

const ids = (group: FocusGroup) => group.items.map((item) => item.id);

Deno.test("items skip disabled buttons, children of a [data-toy-focusable] item and hidden items", () => {
  const { test, groups } = screenWith((host, group) => {
    const list = buttonList(host, ["one", "two", "three"]);
    const document = host.ui.document as FakeUiDocument;
    list.querySelectorAll("#two")[0].setAttribute("disabled", "");
    const stepper = document.createElement("div");
    stepper.id = "stepper";
    stepper.setAttribute("data-toy-focusable", "");
    const inner = document.createElement("button");
    inner.id = "inner";
    stepper.append(inner);
    const hiddenItem = document.createElement("li");
    hiddenItem.setAttribute("hidden", "");
    const hiddenButton = document.createElement("button");
    hiddenButton.id = "hiddenButton";
    hiddenItem.append(hiddenButton);
    list.append(stepper, hiddenItem);
    group(list);
  });
  try {
    assertEquals(ids(groups[0]), ["one", "three", "stepper"]);
    assertEquals(groups[0].orientation, "vertical");
  } finally {
    test.game.stop();
  }
});

Deno.test("roving tabindex follows focusIndex, clicks and Tab (focusin) update the index", () => {
  const { test, groups } = screenWith((host, group) =>
    void group(buttonList(host, ["a", "b", "c"]))
  );
  try {
    const group = groups[0];
    group.focusIndex(2);
    assertEquals([group.index, focusedId(test.document)], [2, "c"]);
    assertEquals(group.items.map((item) => item.getAttribute("tabindex")), ["-1", "-1", "0"]);
    (group.items[0] as FakeUiElement).focus(); // a click or Tab lands on "a"
    assertEquals(group.index, 0);
    assertEquals(group.items.map((item) => item.getAttribute("tabindex")), ["0", "-1", "-1"]);
    group.focusFirst();
    assertEquals(focusedId(test.document), "a");
  } finally {
    test.game.stop();
  }
});

Deno.test("a lone vertical or horizontal group wraps; across its axis move returns false", () => {
  const { test, groups } = screenWith((host, group) =>
    void group(buttonList(host, ["l", "m", "r"]), { orientation: "horizontal" })
  );
  try {
    const group = groups[0];
    assert(group.move("left"), "wraps to the end");
    assertEquals(focusedId(test.document), "r");
    assert(group.move("right"));
    assertEquals(focusedId(test.document), "l");
    assertEquals([group.move("up"), group.move("down")], [false, false]);
  } finally {
    test.game.stop();
  }
});

Deno.test("with two groups neither wraps by default; wrap: true opts in", () => {
  const { test, groups } = screenWith((host, group) => {
    group(buttonList(host, ["a1", "a2"]));
    group(buttonList(host, ["b1", "b2"]), { wrap: true });
  });
  try {
    const [first, second] = groups;
    first.focusIndex(1);
    assertEquals(first.move("down"), false, "an edge without wrap");
    second.focusIndex(1);
    assertEquals(second.move("down"), true);
    assertEquals(focusedId(test.document), "b1");
  } finally {
    test.game.stop();
  }
});

Deno.test("a grid moves by columns and never wraps by default", () => {
  const { test, groups } = screenWith((host, group) =>
    void group(buttonList(host, ["k1", "g1", "k2", "g2"]), { orientation: "grid", columns: 2 })
  );
  try {
    const grid = groups[0];
    assertEquals(grid.move("down"), true);
    assertEquals(focusedId(test.document), "k2");
    assertEquals(grid.move("right"), true);
    assertEquals(focusedId(test.document), "g2");
    assertEquals(grid.move("down"), false);
    assertEquals(grid.move("up"), true);
    assertEquals(focusedId(test.document), "g1");
  } finally {
    test.game.stop();
  }
});

Deno.test("a group starts at the item whose tabindex attribute is 0", () => {
  const { test } = screenWith((host, group) => {
    const list = buttonList(host, ["cancel", "ok"]);
    list.querySelectorAll("#cancel")[0].setAttribute("tabindex", "-1");
    list.querySelectorAll("#ok")[0].setAttribute("tabindex", "0");
    group(list);
  });
  try {
    assertEquals(focusedId(test.document), "ok");
  } finally {
    test.game.stop();
  }
});

Deno.test("items are re-queried after the subtree changes (next flush)", () => {
  const { test, groups } = screenWith((host, group) => void group(buttonList(host, ["a"])));
  try {
    const group = groups[0];
    assertEquals(ids(group), ["a"]);
    const added = test.document.createElement("button");
    added.id = "added";
    group.items[0].parentElement!.parentElement!.append(added);
    test.game.step(1);
    assertEquals(ids(group), ["a", "added"]);
  } finally {
    test.game.stop();
  }
});

Deno.test("a Screen without focus groups gets one implicit vertical group over its root", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(defineScreen({
      name: "implicit",
      doc: "No groups declared.",
      mount: (host) => void buttonList(host, ["x", "y"]),
    }));
    assertEquals(focusedId(test.document), "x");
    test.game.input.press("menuDown");
    test.game.step(1);
    assertEquals(focusedId(test.document), "y");
  } finally {
    test.game.stop();
  }
});

Deno.test("a disposed group leaves its Screen's navigation (the remaining lone group wraps again)", () => {
  const { test, groups } = screenWith((host, group) => {
    group(buttonList(host, ["a1", "a2"]));
    group(buttonList(host, ["b1", "b2"]));
  });
  try {
    const [first, second] = groups;
    first.focusIndex(1);
    assertEquals(first.move("down"), false, "two groups: no wrap");
    second.dispose();
    assertEquals(first.move("down"), true, "alone now: wraps");
    assertEquals(focusedId(test.document), "a1");
  } finally {
    test.game.stop();
  }
});
