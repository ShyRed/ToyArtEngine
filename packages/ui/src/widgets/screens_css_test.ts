/**
 * The Screens v2 rules (UI-22, M22 contract §1 invariants 4-5, §3.1, §13): no literal colours, every
 * font-size on the Text Scale, keyframes that animate only transform and opacity, the pause blur
 * only at `medium` Quality and above, the phone layout, and each sheet mounted once.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { FOCUS_RING_CSS } from "../screens/focus_ring_css.ts";
import { createScreenTestUi } from "../screens/screen_test_support.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";
import { CONTROL_CSS } from "./controls_css.ts";
import { LOADING_CSS } from "./loading_css.ts";
import { ensureScreensCss, PAUSE_BLUR_PX, SCREENS_CSS } from "./screens_css.ts";

const SHEETS: Readonly<Record<string, string>> = {
  SCREENS_CSS,
  LOADING_CSS,
  CONTROL_CSS,
  FOCUS_RING_CSS,
};

/** Colour literals the token rule forbids (hex, functional and common named colours). */
const LITERAL_COLOUR =
  /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch|oklab)\(|:\s*(?:white|black|red|blue|green|gray|grey)\b/i;

Deno.test("the M22 sheets use tokens only: no literal colours", () => {
  for (const [name, css] of Object.entries(SHEETS)) {
    const match = css.match(LITERAL_COLOUR);
    assertEquals(match, null, `${name}: ${match?.[0]}`);
  }
});

Deno.test("every font-size follows the Text Scale", () => {
  for (const [name, css] of Object.entries(SHEETS)) {
    for (const match of css.matchAll(/font-size:\s*([^;}]+)/g)) {
      assert(match[1].includes("var(--toy-text-scale"), `${name}: font-size ${match[1]}`);
    }
  }
});

Deno.test("keyframes animate only transform and opacity", () => {
  for (const [name, css] of Object.entries(SHEETS)) {
    for (const frames of css.matchAll(/@keyframes [\w-]+ \{(.*?)\}\s*\}/gs)) {
      for (const property of frames[1].matchAll(/([\w-]+):/g)) {
        assert(["transform", "opacity"].includes(property[1]), `${name}: ${property[1]}`);
      }
    }
  }
});

Deno.test("the pause blur applies at medium and above only, never at low", () => {
  const blurRules = SCREENS_CSS.split("}").filter((rule) => rule.includes("blur("));
  assertEquals(blurRules.length, 1);
  const selector = blurRules[0];
  for (const level of ["medium", "high", "ultra"]) {
    assert(selector.includes(`[data-toy-quality="${level}"]`), level);
  }
  assert(!selector.includes(`[data-toy-quality="low"]`));
  assert(selector.includes(`blur(${PAUSE_BLUR_PX}px)`));
  assert(SCREENS_CSS.includes('[data-toy-quality="low"] .toy-backdrop { backdrop-filter: none; }'));
});

Deno.test("phones get the full-width layout and the collapsible preview", () => {
  const start = SCREENS_CSS.indexOf("@media (max-width: 599.98px)");
  assert(start >= 0, "a phone media query below 600 CSS px");
  const phone = SCREENS_CSS.slice(start);
  assert(phone.includes(".toy-settings__preview-toggle { display: inline-flex;"));
  assert(
    phone.includes('[data-toy-collapsed="true"] .toy-settings__preview-body { display: none; }'),
  );
});

/** The declarations of the first rule of `css` whose selector ends with `selector`. */
function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  assert(start >= 0, selector);
  return css.slice(start, css.indexOf("}", start));
}

Deno.test("the title plate widens with the Text Scale: no max-width caps it at 40 %", () => {
  const title = ruleBody(SCREENS_CSS, ".toy-screen.toy-title");
  assert(title.includes("width: max(40%, min(calc(20rem * var(--toy-text-scale, 1)), 100%))"));
  const maxWidth = /max-width:\s*([^;]+);/.exec(title);
  assertEquals(maxWidth?.[1], "100%");
});

Deno.test("the title plate is opaque behind its content box; only the right padding fades", () => {
  const title = ruleBody(SCREENS_CSS, ".toy-screen.toy-title");
  assert(
    title.includes(
      "linear-gradient(90deg, var(--toy-color-panel) calc(100% - var(--toy-space-6, 24px)), transparent)",
    ),
  );
  assert(title.includes("padding: var(--toy-space-8, 40px) var(--toy-space-6, 24px)"));
});

Deno.test("the keyboard and gamepad focus ring reads the focus ring tokens, as BASE_CSS does", () => {
  const ring = FOCUS_RING_CSS.split("\n")[0];
  assert(ring.includes("outline: var(--toy-focus-ring-width) solid var(--toy-focus-ring-color)"));
  assert(ring.includes("outline-offset: var(--toy-focus-ring-offset)"));
  assertEquals(ring.match(/--toy-color-focus|\d+px/g), null, "no hard-coded colour or size");
});

Deno.test("the side settings panel hides the Screens and backdrops below it, so the view stays clear", () => {
  // Opened from pause, the pause menu and its dimmed, blurred backdrop would otherwise show in the
  // right part of the view that the side layout leaves open for the live graphics preview.
  assert(SCREENS_CSS.includes(".toy-screen:has(~ .toy-settings--side)"));
  assert(SCREENS_CSS.includes(".toy-backdrop:has(~ .toy-backdrop + .toy-settings--side)"));
  const rule = SCREENS_CSS.slice(SCREENS_CSS.indexOf(".toy-screen:has(~ .toy-settings--side)"));
  assert(rule.slice(0, rule.indexOf("}")).includes("visibility: hidden"));
});

Deno.test("ensureScreensCss mounts the rules once on the Overlay root", () => {
  const test = createScreenTestUi();
  try {
    ensureScreensCss(test.ui);
    ensureScreensCss(test.ui);
    const root = test.ui.layer("modal")!.parentElement as FakeUiElement;
    const styles = root.querySelectorAll("style[data-toyart-screens]");
    assertEquals(styles.length, 1);
    assertEquals(styles[0].textContent, SCREENS_CSS);
  } finally {
    test.game.stop();
  }
});

Deno.test("the loading tip's label keeps its width; only the tip text wraps", () => {
  // A long tip squeezed the label "Tip" into a column of single letters (the QA-23 captures).
  assert(LOADING_CSS.includes(".toy-loading__tip-label { flex: none; white-space: nowrap;"));
  assert(LOADING_CSS.includes(".toy-loading__tip-text { flex: 1 1 auto; min-width: 0; }"));
});
