/**
 * Text Scale (A11Y-03; M18 contract §13.3, §19.1): `ui.theme.textScale` writes `--toy-text-scale`
 * on the Overlay root (1..2, RangeError outside), every text size of the Overlay style sheets
 * multiplies by it (`--toy-text-min` included), rem row heights scale with it, and no rule clips
 * text with an ellipsis.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { BASE_CSS } from "../overlay/base_css.ts";
import { TOUCH_CSS } from "../overlay/touch_css.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { CONTROL_CSS } from "../widgets/controls_css.ts";
import { DIALOGUE_CSS } from "../widgets/dialogue_css.ts";
import { HUD_CSS } from "../widgets/hud/hud_css.ts";
import { LOADING_CSS } from "../widgets/loading_css.ts";
import { SCREENS_CSS } from "../widgets/screens_css.ts";
import { TOASTS_CSS } from "../widgets/toasts_css.ts";

/** Every value of `property` in `css`. */
function declarations(css: string, property: string): string[] {
  return [...css.matchAll(new RegExp(`(?:^|[;{\\s])${property}:\\s*([^;}]+)`, "g"))].map((m) =>
    m[1].trim()
  );
}

const SHEETS: Readonly<Record<string, string>> = {
  BASE_CSS,
  CONTROL_CSS,
  TOUCH_CSS,
  // M22 §2.3: the per-area style sheets.
  SCREENS_CSS,
  LOADING_CSS,
  HUD_CSS,
  TOASTS_CSS,
  DIALOGUE_CSS,
};

/** The semantic type scale (M22 §3.1): each step is already × `--toy-text-scale`. */
const TYPE_SCALE_TOKEN = /var\(--toy-text-(xs|s|m|l|xl|xxl)\b/;

Deno.test("every font-size follows the Text Scale (directly or through --toy-text-min)", () => {
  for (const [name, css] of Object.entries(SHEETS)) {
    const sizes = declarations(css, "font-size");
    for (const size of sizes) {
      assert(
        size.includes("var(--toy-text-scale") || size.includes("var(--toy-text-min)") ||
          TYPE_SCALE_TOKEN.test(size),
        `${name}: font-size ${size}`,
      );
    }
  }
  assert(declarations(BASE_CSS, "font-size").length >= 4);
  assert(
    BASE_CSS.includes(
      "--toy-text-min: calc(max(16px, 1rem) * var(--toy-text-scale) + var(--toy-text-boost));",
    ),
  );
  assert(BASE_CSS.includes("--toy-text-scale: 1;"));
});

Deno.test("rem row heights scale with the text; nothing clips text with an ellipsis", () => {
  for (const [name, css] of Object.entries(SHEETS)) {
    for (const height of declarations(css, "min-height")) {
      if (!height.includes("rem")) continue;
      assert(height.includes("var(--toy-text-scale"), `${name}: min-height ${height}`);
    }
    assertEquals(css.includes("ellipsis"), false, name);
  }
});

Deno.test("ui.theme.textScale writes --toy-text-scale on the Overlay root; 1..2 only", async () => {
  const { game, ui, document } = createTestUi();
  try {
    await game.start();
    const root = document!.querySelectorAll("[data-toyart-overlay]")[0] as FakeUiElement;
    const flush = () => uiRuntimeInternal(ui).flushFrame();
    flush();
    assertEquals(ui.theme.textScale, 1);
    assertEquals(root.style.getPropertyValue("--toy-text-scale"), "1");
    ui.theme.textScale = 2;
    flush();
    assertEquals(root.style.getPropertyValue("--toy-text-scale"), "2");
    const writes = root.writes.style;
    flush();
    assertEquals(root.writes.style, writes, "an unchanged scale writes nothing");
    for (const wrong of [0.5, 2.25, Number.NaN]) {
      assertThrows(() => (ui.theme.textScale = wrong), RangeError);
    }
    assertEquals(ui.theme.textScale, 2);
  } finally {
    game.stop();
  }
});
