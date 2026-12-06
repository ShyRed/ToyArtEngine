/**
 * The slider control (UI-15, M16 contract §17.2): a labelled `role="slider"` focus group item with
 * `aria-valuetext`, menuLeft/menuRight stepping by `step` through navigation (focus stays), clamping
 * at the ends, Home/End/PageUp/PageDown, pointer press and drag, a localized `format` re-rendered
 * after a locale switch, the theme rules added once, and TAE9410/TAE9403.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { defineScreen } from "../screens/define_screen.ts";
import { createScreenTestUi, pressFor } from "../screens/screen_test_support.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { sliderControl, type SliderControlOptions, snapSliderValue } from "./slider_control.ts";

/** A Screen whose only group item is a 0..100 step 10 slider over `state.value`. */
function sliderScreen(state: { value: number }, extra: Partial<SliderControlOptions> = {}) {
  return defineScreen({
    name: "sliderScreen",
    doc: "A slider in a group.",
    mount(host) {
      const slider = sliderControl(host.ui, {
        labelKey: "menu.language",
        min: 0,
        max: 100,
        step: 10,
        value: () => state.value,
        onChange: (value) => (state.value = value),
        ...extra,
      });
      host.element.append(slider.element);
      host.focusGroup(host.element);
    },
  });
}

const sliderOf = (test: ReturnType<typeof createScreenTestUi>) =>
  (test.ui.slot("modal") as FakeUiElement).querySelector('[role="slider"]')!;

Deno.test("structure: a labelled slider item with value attributes and an aria-hidden readout", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(sliderScreen({ value: 30 }));
    test.game.step(1);
    const control = sliderOf(test);
    const root = control.parentElement!;
    assertEquals(root.getAttribute("class"), "toy-slider");
    const label = root.querySelector(".toy-text")!;
    assertEquals(label.textContent, "Language");
    assertEquals(control.getAttribute("aria-labelledby"), label.id);
    assert(control.hasAttribute("data-toy-focusable"));
    assertEquals(
      ["aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext"].map((name) =>
        control.getAttribute(name)
      ),
      ["0", "100", "30", "30"],
    );
    const output = root.querySelector(".toy-slider__value")!;
    assertEquals([output.textContent, output.getAttribute("aria-hidden")], ["30", "true"]);
    assertEquals(control.style.getPropertyValue("--toy-slider-fill"), "30%");
    assertEquals(control.querySelector("button"), null, "no interactive content in a slider");
    assertEquals(test.document.activeElement, control);
  } finally {
    test.game.stop();
  }
});

Deno.test("menuRight/menuLeft step by step, clamp at the ends and keep focus", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: 90 };
    test.ui.screens.push(sliderScreen(state));
    test.game.step(1);
    pressFor(test, "menuRight");
    assertEquals(state.value, 100);
    pressFor(test, "menuRight");
    assertEquals(state.value, 100, "clamped at max, no change");
    pressFor(test, "menuLeft");
    pressFor(test, "menuLeft");
    assertEquals(state.value, 80);
    assertEquals(sliderOf(test).getAttribute("aria-valuenow"), "80");
    assertEquals(test.document.activeElement, sliderOf(test), "focus stays on the slider");
  } finally {
    test.game.stop();
  }
});

Deno.test("Home, End, PageUp and PageDown jump; other keys are left alone", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: 50 };
    test.ui.screens.push(sliderScreen(state, { step: 5 }));
    test.game.step(1);
    const control = sliderOf(test);
    assert(control.dispatch("keydown", { key: "End" }).defaultPrevented);
    assertEquals(state.value, 100);
    control.dispatch("keydown", { key: "PageDown" });
    assertEquals(state.value, 50);
    control.dispatch("keydown", { key: "Home" });
    assertEquals(state.value, 0);
    control.dispatch("keydown", { key: "PageUp" });
    assertEquals(state.value, 50);
    assertEquals(control.dispatch("keydown", { key: "KeyA" }).defaultPrevented, false);
  } finally {
    test.game.stop();
  }
});

Deno.test("a pointer press jumps to its position and a drag follows until pointerup", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: 0 };
    test.ui.screens.push(sliderScreen(state));
    test.game.step(1);
    const control = sliderOf(test);
    control.rect = { left: 100, top: 0, width: 200, height: 40 };
    control.dispatch("pointerdown", { clientX: 200, pointerId: 1 });
    assertEquals(state.value, 50);
    control.dispatch("pointermove", { clientX: 262 });
    assertEquals(state.value, 80, "snapped to the step");
    control.dispatch("pointermove", { clientX: 900 });
    assertEquals(state.value, 100, "clamped");
    control.dispatch("pointerup", {});
    control.dispatch("pointermove", { clientX: 100 });
    assertEquals(state.value, 100, "no drag after pointerup");
    assertEquals(test.document.activeElement, control);
  } finally {
    test.game.stop();
  }
});

Deno.test("format writes the readout and aria-valuetext, again after a locale switch", () => {
  const test = createScreenTestUi();
  try {
    const state = { value: 40 };
    test.ui.screens.push(sliderScreen(state, {
      format: (value) => `${test.ui.localization.t("menu.resume")} ${value}`,
    }));
    test.game.step(1);
    const control = sliderOf(test);
    assertEquals(control.getAttribute("aria-valuetext"), "Resume 40");
    test.ui.localization.setLocale("de");
    test.game.step(1);
    assertEquals(control.getAttribute("aria-valuetext"), "Weiter 40");
    const output = control.parentElement!.querySelector("output")!;
    assertEquals(output.textContent, "Weiter 40");
  } finally {
    test.game.stop();
  }
});

Deno.test("the control rules are added to the Overlay root once", () => {
  const test = createScreenTestUi();
  try {
    test.ui.screens.push(sliderScreen({ value: 0 }));
    sliderControl(test.ui, {
      labelKey: "menu.language",
      min: 0,
      max: 1,
      step: 0.5,
      value: () => 0,
      onChange() {},
    }).dispose();
    const styles = test.document.querySelectorAll("style[data-toyart-controls]");
    assertEquals(styles.length, 1);
    assert(styles[0].textContent.includes(".toy-slider"));
  } finally {
    test.game.stop();
  }
});

Deno.test("snapSliderValue snaps to min + k × step and clamps", () => {
  const options = { min: 0.5, max: 1, step: 0.05 };
  assertEquals(snapSliderValue(0.74, options), 0.75);
  assertEquals(snapSliderValue(0.1, options), 0.5);
  assertEquals(snapSliderValue(7, options), 1);
  assertEquals(snapSliderValue(Number.NaN, options), 0.5);
});

Deno.test("TAE9410 for min ≥ max or step ≤ 0; TAE9403 without a document", () => {
  const test = createScreenTestUi();
  try {
    const base = { labelKey: "menu.language", value: () => 0, onChange() {} };
    for (const bad of [{ min: 1, max: 1, step: 1 }, { min: 0, max: 1, step: 0 }]) {
      assertThrows(() => sliderControl(test.ui, { ...base, ...bad }), Error, "TAE9410");
    }
  } finally {
    test.game.stop();
  }
  const headless = createTestUi({ document: null });
  try {
    assertThrows(
      () =>
        sliderControl(headless.ui, {
          labelKey: "x",
          min: 0,
          max: 1,
          step: 1,
          value: () => 0,
          onChange() {},
        }),
      Error,
      "TAE9403",
    );
  } finally {
    headless.game.stop();
  }
});
