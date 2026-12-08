/**
 * The Choice Stepper (UI-05, UI-10, M05 contract §12.4): `role="slider"` with `aria-valuetext` and
 * `aria-valuenow` per step and per locale (one write per flush), `lang` per choice, an
 * `aria-hidden` output, menuLeft/menuRight/menuConfirm through navigation, wrap and no-wrap
 * (disabled arrow at the end), arrow buttons that are no focus items and keep focus, per-runtime
 * ids, a value outside the choices, and TAE9405.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { defineScreen } from "../screens/define_screen.ts";
import type { FocusGroup } from "../screens/focus_group.ts";
import { createScreenTestUi, pressFor } from "../screens/screen_test_support.ts";
import type { UiRuntime } from "../ui_runtime.ts";
import { choiceStepper, type ChoiceStepperOptions } from "./choice_stepper.ts";

type Choice = "resume" | "language" | "paused";

/** A Screen whose only group item is a stepper over three choices held in `state.value`. */
function stepperScreen(
  state: { value: Choice },
  extra: Partial<ChoiceStepperOptions<Choice>> = {},
) {
  const groups: FocusGroup[] = [];
  const screen = defineScreen({
    name: "stepperScreen",
    doc: "A Choice Stepper in a group.",
    mount(host) {
      const stepper = choiceStepper<Choice>(host.ui, {
        labelKey: "menu.language",
        choices: [
          { value: "resume", key: "menu.resume", lang: "en" },
          { value: "language", key: "menu.language" },
          { value: "paused", key: "menu.paused" },
        ],
        value: () => state.value,
        onChange: (value) => (state.value = value),
        ...extra,
      });
      const document = host.ui.document!;
      const list = document.createElement("ul");
      const item = document.createElement("li");
      item.append(stepper.element);
      list.append(item);
      host.element.append(list);
      groups.push(host.focusGroup(list));
    },
  });
  return { screen, groups };
}

const parts = (ui: UiRuntime) => {
  const slot = ui.slot("modal") as FakeUiElement;
  return {
    control: slot.querySelector('[role="slider"]')!,
    output: slot.querySelector(".toy-stepper__value")!,
    previous: slot.querySelector(".toy-stepper__previous")!,
    next: slot.querySelector(".toy-stepper__next")!,
    label: slot.querySelector(".toy-stepper .toy-text")!,
  };
};

Deno.test("structure: a labelled slider item with an aria-hidden output and two named arrow buttons", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: "resume" as Choice };
    const { screen, groups } = stepperScreen(state);
    test.ui.screens.push(screen);
    test.game.step(1);
    const { control, output, previous, next, label } = parts(test.ui);
    assertEquals(label.textContent, "Language");
    assert(/^toy-stepper-\d+-label$/.test(label.id));
    assertEquals(control.getAttribute("aria-labelledby"), label.id);
    assertEquals(control.getAttribute("aria-orientation"), "horizontal");
    assertEquals([control.getAttribute("aria-valuemin"), control.getAttribute("aria-valuemax")], [
      "0",
      "2",
    ]);
    assert(control.hasAttribute("data-toy-focusable"));
    assertEquals(output.tagName, "OUTPUT");
    assertEquals(output.getAttribute("aria-hidden"), "true");
    assertEquals([output.textContent, control.getAttribute("aria-valuetext")], [
      "Resume",
      "Resume",
    ]);
    assertEquals(control.getAttribute("aria-valuenow"), "0");
    assertEquals(output.getAttribute("lang"), "en");
    for (const button of [previous, next]) {
      assertEquals(button.getAttribute("tabindex"), "-1");
      assertEquals(button.getAttribute("type"), "button");
    }
    assertEquals([previous.getAttribute("aria-label"), next.getAttribute("aria-label")], [
      "Previous",
      "Next",
    ]);
    assertEquals(groups[0].items, [control], "the arrow buttons are never focus group items");
    // A slider holds no interactive content (axe nested-interactive): the buttons are siblings.
    assertEquals(control.querySelector("button"), null);
    assertEquals(control.children.length, 1);
    assertEquals(
      [previous.parentElement, control.parentElement, next.parentElement].map((parent) =>
        parent?.getAttribute("class")
      ),
      ["toy-stepper", "toy-stepper", "toy-stepper"],
    );
    assertEquals(test.document.activeElement, control);
  } finally {
    test.game.stop();
  }
});

Deno.test("menuRight/menuLeft step the value, menuConfirm steps forward; one write per flush", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: "resume" as Choice };
    test.ui.screens.push(stepperScreen(state).screen);
    test.game.step(1);
    const { control, output } = parts(test.ui);
    const writes = control.writes.attributes;
    pressFor(test, "menuRight");
    assertEquals(state.value, "language");
    assertEquals([output.textContent, control.getAttribute("aria-valuenow")], ["Language", "1"]);
    assertEquals(output.getAttribute("lang"), null, "a choice without lang removes it");
    assert(control.writes.attributes - writes <= 3, "valuetext and valuenow once");
    pressFor(test, "menuConfirm");
    assertEquals(state.value, "paused");
    pressFor(test, "menuRight");
    assertEquals(state.value, "resume", "wraps by default");
    pressFor(test, "menuLeft");
    assertEquals(state.value, "paused");
    assertEquals(test.document.activeElement, control, "focus stays on the stepper");
  } finally {
    test.game.stop();
  }
});

Deno.test("a locale switch re-renders the text once in the next flush", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: "resume" as Choice };
    test.ui.screens.push(stepperScreen(state).screen);
    test.game.step(1);
    const { control, output } = parts(test.ui);
    const textWrites = output.writes.text;
    test.ui.localization.setLocale("de");
    test.game.step(1);
    assertEquals([output.textContent, control.getAttribute("aria-valuetext")], [
      "Weiter",
      "Weiter",
    ]);
    assertEquals(output.writes.text - textWrites, 1);
    test.game.step(3);
    assertEquals(output.writes.text - textWrites, 1, "nothing changes, nothing written");
  } finally {
    test.game.stop();
  }
});

Deno.test("wrap: false disables the arrow at an end and makes the step a no-op", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: "paused" as Choice };
    test.ui.screens.push(stepperScreen(state, { wrap: false }).screen);
    test.game.step(1);
    const { previous, next } = parts(test.ui);
    assert(next.hasAttribute("disabled"));
    assert(!previous.hasAttribute("disabled"));
    pressFor(test, "menuRight");
    assertEquals(state.value, "paused");
    next.click();
    assertEquals(state.value, "paused", "a click on the disabled end does nothing either");
    pressFor(test, "menuLeft");
    assertEquals(state.value, "language");
    assert(!next.hasAttribute("disabled"));
  } finally {
    test.game.stop();
  }
});

Deno.test("arrow buttons step on click, prevent focus on pointerdown and keep focus on the slider", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: "resume" as Choice };
    test.ui.screens.push(stepperScreen(state).screen);
    const { control, previous, next } = parts(test.ui);
    assert(next.dispatch("pointerdown").defaultPrevented);
    assert(next.dispatch("mousedown").defaultPrevented);
    next.click();
    next.click(); // two clicks within one Frame step twice
    assertEquals(state.value, "paused");
    previous.click();
    assertEquals(state.value, "language");
    assertEquals(test.document.activeElement, control);
  } finally {
    test.game.stop();
  }
});

Deno.test("a value outside the choices shows the first; ids are unique per runtime", () => {
  const test = createScreenTestUi();
  try {
    const options = {
      labelKey: "menu.language",
      choices: [{ value: "en", key: "language.en" }, { value: "de", key: "language.de" }],
      value: () => "fr",
      onChange: () => {},
    };
    const first = choiceStepper(test.ui, options);
    const second = choiceStepper(test.ui, options);
    test.ui.mount("center", first.element);
    test.game.step(1);
    const firstLabel = first.element.querySelector(".toy-text")!;
    const secondLabel = second.element.querySelector(".toy-text")!;
    assert(firstLabel.id !== secondLabel.id);
    assertEquals(first.element.querySelector("output")!.textContent, "English");
    first.dispose();
    second.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("TAE9405 for fewer than 2 choices", () => {
  const test = createScreenTestUi();
  try {
    for (const count of [0, 1]) {
      const choices = Array.from(
        { length: count },
        (_, i) => ({ value: `v${i}`, key: "menu.resume" }),
      );
      assertThrows(
        () =>
          choiceStepper(test.ui, {
            labelKey: "menu.language",
            choices,
            value: () => "v0",
            onChange() {},
          }),
        Error,
        "TAE9405",
      );
    }
  } finally {
    test.game.stop();
  }
});

Deno.test("many choices work; each arrow button is named with the stepper's label", () => {
  const test = createScreenTestUi();
  try {
    const choices = Array.from({ length: 40 }, (_, i) => ({ value: `v${i}`, key: "menu.resume" }));
    let value = "v39";
    const stepper = choiceStepper(test.ui, {
      labelKey: "menu.language",
      choices,
      value: () => value,
      onChange(next) {
        value = next;
      },
    });
    test.game.step(1);
    const control = stepper.element.querySelector(".toy-stepper__control")!;
    assertEquals(control.getAttribute("aria-valuenow"), "39");
    const label = stepper.element.querySelector(".toy-text")!;
    for (const selector of [".toy-stepper__previous", ".toy-stepper__next"]) {
      const arrow = stepper.element.querySelector(selector)!;
      assertEquals(arrow.getAttribute("aria-labelledby"), `${arrow.id} ${label.id}`);
    }
    stepper.dispose();
  } finally {
    test.game.stop();
  }
});

Deno.test("a choice's hintKey shows a hint and aria-describedby while it is selected (M21)", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: "resume" as Choice };
    test.ui.screens.push(
      stepperScreen(state, {
        choices: [
          { value: "resume", key: "menu.resume" },
          { value: "language", key: "menu.language", hintKey: "menu.paused" },
        ],
      }).screen,
    );
    test.game.step(1);
    const slot = test.ui.slot("modal") as FakeUiElement;
    const { control } = parts(test.ui);
    const hint = slot.querySelector(".toy-stepper__hint")!;
    assert(hint.hasAttribute("hidden"));
    assertEquals(control.getAttribute("aria-describedby"), null);
    pressFor(test, "menuRight");
    assertEquals(hint.hasAttribute("hidden"), false);
    assertEquals(hint.getAttribute("data-toy-text"), "menu.paused");
    assertEquals(control.getAttribute("aria-describedby"), hint.id);
    pressFor(test, "menuRight");
    assert(hint.hasAttribute("hidden"));
    assertEquals(control.getAttribute("aria-describedby"), null);
  } finally {
    test.game.stop();
  }
});
