/**
 * Menu navigation (UI-10, M05 contract §11.5): moves inside a group with wrap, hold-to-repeat
 * timing by real time (`game.advance`), two vertical groups with default options, a horizontal
 * group under a vertical one, Screen-level wrap, the perpendicular no-op, value controls,
 * confirm and `lastActivation`, back with onBack / dismissible, and navigation pausing while the
 * Screen's Binding Context is not active.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { defineScreen } from "./define_screen.ts";
import { NAV_REPEAT_DELAY_S, NAV_REPEAT_INTERVAL_S } from "./navigation.ts";
import { advanceFrames } from "../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { buttonList, createScreenTestUi, focusedId, pressFor } from "./screen_test_support.ts";

const single = defineScreen({
  name: "single",
  doc: "One vertical group.",
  mount: (host) => void host.focusGroup(buttonList(host, ["a", "b", "c"])),
});

const twoGroups = defineScreen({
  name: "twoGroups",
  doc: "Two vertical groups with default options.",
  mount(host) {
    host.focusGroup(buttonList(host, ["g1a", "g1b"]));
    host.focusGroup(buttonList(host, ["g2a", "g2b"]));
  },
});

const mixed = defineScreen({
  name: "mixed",
  doc: "A vertical group above a horizontal one.",
  mount(host) {
    host.focusGroup(buttonList(host, ["v1", "v2"]));
    host.focusGroup(buttonList(host, ["h1", "h2", "h3"]), { orientation: "horizontal" });
  },
});

Deno.test("menuDown and menuUp move inside a single group and wrap at its ends", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(single);
    const visited = [focusedId(test.document)];
    for (const action of ["menuDown", "menuDown", "menuDown", "menuUp"] as const) {
      pressFor(test, action);
      visited.push(focusedId(test.document));
    }
    assertEquals(visited, ["a", "b", "c", "a", "c"]);
    const c = test.document.activeElement as FakeUiElement;
    assertEquals(c.lastFocusOptions, { focusVisible: true });
  } finally {
    test.game.stop();
  }
});

Deno.test("a perpendicular direction in a single vertical group does nothing", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(single);
    pressFor(test, "menuRight");
    pressFor(test, "menuLeft");
    assertEquals(focusedId(test.document), "a");
  } finally {
    test.game.stop();
  }
});

Deno.test("two vertical groups: edges cross to the neighbour group, wrapping at Screen level", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(twoGroups);
    const visited = [focusedId(test.document)];
    for (let i = 0; i < 4; i++) {
      pressFor(test, "menuDown");
      visited.push(focusedId(test.document));
    }
    assertEquals(visited, ["g1a", "g1b", "g2a", "g2b", "g1a"]);
    pressFor(test, "menuUp");
    assertEquals(focusedId(test.document), "g2b", "up from the first group's first item");
  } finally {
    test.game.stop();
  }
});

Deno.test("a horizontal group under a vertical one: down enters it, right moves, down wraps", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(mixed);
    pressFor(test, "menuDown");
    pressFor(test, "menuDown");
    assertEquals(focusedId(test.document), "h1");
    pressFor(test, "menuRight");
    pressFor(test, "menuRight");
    assertEquals(focusedId(test.document), "h3");
    pressFor(test, "menuRight");
    assertEquals(focusedId(test.document), "v1", "past the last group's end: Screen-level wrap");
    pressFor(test, "menuLeft");
    assertEquals(focusedId(test.document), "h3", "left from the first group goes to the last item");
    pressFor(test, "menuDown");
    assertEquals(focusedId(test.document), "v1", "down across a horizontal group goes on");
  } finally {
    test.game.stop();
  }
});

Deno.test("hold-to-repeat: the first repeat after 400 ms, then every 120 ms of real time", () => {
  const test = createScreenTestUi();
  try {
    const ids = Array.from({ length: 12 }, (_, i) => `item${i}`);
    const long = defineScreen({
      name: "long",
      doc: "Twelve items.",
      mount: (host) => void host.focusGroup(buttonList(host, ids)),
    });
    test.ui.screens.push(long);
    assertEquals([NAV_REPEAT_DELAY_S, NAV_REPEAT_INTERVAL_S], [0.4, 0.12]);
    test.game.input.press("menuDown");
    const indices: number[] = [];
    for (let frame = 0; frame < 10; frame++) {
      test.game.advance(0.1);
      indices.push(ids.indexOf(focusedId(test.document)));
    }
    // Frame 1 presses; held 0.1..0.9 s afterwards: repeats at 0.4, 0.52, 0.64, 0.76, 0.88.
    assertEquals(indices, [1, 1, 1, 1, 2, 2, 3, 4, 5, 6]);
    test.game.input.release("menuDown");
    advanceFrames(test.game, 6, 0.1);
    assertEquals(focusedId(test.document), "item6", "a released direction stops repeating");
  } finally {
    test.game.stop();
  }
});

Deno.test("hold-to-repeat follows the menu repeat settings (M22 §13.5)", () => {
  const test = createScreenTestUi();
  try {
    const ids = Array.from({ length: 12 }, (_, i) => `item${i}`);
    const long = defineScreen({
      name: "long",
      doc: "Twelve items.",
      mount: (host) => void host.focusGroup(buttonList(host, ids)),
    });
    uiRuntimeInternal(test.ui).setMenuRepeat(0.25, 0.2);
    test.ui.screens.push(long);
    test.game.input.press("menuDown");
    const indices: number[] = [];
    for (let frame = 0; frame < 8; frame++) {
      test.game.advance(0.1);
      indices.push(ids.indexOf(focusedId(test.document)));
    }
    // Frame 1 presses; held 0.1..0.7 s afterwards: repeats at 0.25, 0.45, 0.65.
    assertEquals(indices, [1, 1, 1, 2, 2, 3, 3, 4]);
    test.game.input.release("menuDown");
    test.game.advance(0.1);
    uiRuntimeInternal(test.ui).setMenuRepeat(Number.NaN, -1);
    test.game.input.press("menuDown");
    advanceFrames(test.game, 5, 0.1); // the defaults again: a repeat at 0.4 s
    assertEquals(focusedId(test.document), "item6");
  } finally {
    test.game.stop();
  }
});

Deno.test("menuConfirm clicks the focused item and reports the activation source", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(single);
    pressFor(test, "menuConfirm");
    const a = test.document.querySelectorAll("#a")[0];
    assertEquals(a.getAttribute("data-clicks"), "1");
    assertEquals(test.ui.lastActivation, "keyboard");
    const runtime = test.game.input as unknown as { noteDevice(device: string): void };
    runtime.noteDevice("gamepad");
    pressFor(test, "menuConfirm");
    assertEquals(a.getAttribute("data-clicks"), "2");
    assertEquals(test.ui.lastActivation, "gamepad", "a gamepad click carries no user activation");
  } finally {
    test.game.stop();
  }
});

Deno.test("menuBack: onBack handles it, otherwise a dismissible Screen pops and a root one stays", () => {
  const test = createScreenTestUi();
  try {
    let backs = 0;
    const handled = defineScreen({
      name: "handled",
      doc: "onBack returns true.",
      mount(host) {
        buttonList(host, ["x"]);
        return { onBack: () => (backs++, true) };
      },
    });
    const root = defineScreen({
      name: "root",
      doc: "Not dismissible.",
      dismissible: false,
      mount: (host) => void buttonList(host, ["y"]),
    });
    test.ui.screens.push(handled);
    pressFor(test, "menuBack");
    assertEquals([backs, test.ui.screens.names], [1, ["handled"]]);
    test.ui.screens.pop();
    test.ui.screens.push(single);
    pressFor(test, "menuBack");
    assertEquals(test.ui.screens.names, [], "dismissible by default");
    test.ui.screens.push(root);
    pressFor(test, "menuBack");
    assertEquals(test.ui.screens.names, ["root"], "dismissible: false ignores menuBack");
  } finally {
    test.game.stop();
  }
});

Deno.test("menuLeft/menuRight step a focused range input and dispatch input and change", () => {
  const test = createScreenTestUi();
  try {
    const events: string[] = [];
    const slider = defineScreen({
      name: "slider",
      doc: "A range input in a label.",
      mount(host) {
        const document = host.ui.document!;
        const label = document.createElement("label");
        const range = document.createElement("input");
        range.id = "volume";
        range.setAttribute("type", "range");
        range.setAttribute("min", "0");
        range.setAttribute("max", "10");
        range.setAttribute("step", "2");
        range.setAttribute("value", "4");
        range.addEventListener("input", () => events.push("input"));
        range.addEventListener("change", () => events.push("change"));
        label.append(range);
        host.element.append(label);
        host.focusGroup(host.element);
      },
    });
    test.ui.screens.push(slider);
    const range = test.document.querySelectorAll("#volume")[0];
    pressFor(test, "menuRight");
    assertEquals(range.getAttribute("value"), "6");
    pressFor(test, "menuLeft");
    pressFor(test, "menuLeft");
    assertEquals(range.getAttribute("value"), "2");
    assertEquals(events, ["input", "change", "input", "change", "input", "change"]);
    assertEquals(focusedId(test.document), "volume", "a value control keeps focus");
  } finally {
    test.game.stop();
  }
});

Deno.test("navigation pauses while the Screen's Binding Context is not active", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(single);
    const release = test.game.input.contexts.push("blocked", { reason: "test" });
    pressFor(test, "menuDown");
    assertEquals(focusedId(test.document), "a");
    release();
    pressFor(test, "menuDown");
    assertEquals(focusedId(test.document), "b");
  } finally {
    test.game.stop();
  }
});

Deno.test("openOn opens on the pressed edge; that Frame's menuBack does not close it again", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.openOn("pause", single, { touchButton: false });
    test.game.input.press("pause");
    test.game.input.press("menuBack"); // Escape drives both Actions in one Frame
    test.game.step(1);
    assertEquals(test.ui.screens.names, ["single"]);
    test.game.input.release("pause");
    test.game.input.release("menuBack");
    test.game.step(1);
    assert(test.ui.screens.isOpen("single"));
    pressFor(test, "pause");
    assertEquals(test.ui.screens.names, ["single"], "a modal top blocks openOn");
  } finally {
    test.game.stop();
  }
});
