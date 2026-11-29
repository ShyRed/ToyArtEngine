/**
 * Reduced motion on the Overlay (A11Y-06, M05 contract §4.1, §4.3): `setReduceMotion` before attach
 * is written to `data-toy-reduce-motion` before anything else, so the first queued Screen's root
 * already animates with the fade; later changes are written in the flush's write pass and mirrored
 * by `ui.reduceMotion`; every reduced-motion rule of `BASE_CSS` keys off the attribute (no
 * `@media (prefers-reduced-motion)` rule, so the setting "off" really turns it off).
 *
 * @module
 */

import { assert, assertEquals, assertFalse } from "@std/assert";
import { BASE_CSS } from "./base_css.ts";
import { defineScreen } from "../screens/define_screen.ts";
import { createDetachedUi, createTestUi } from "../testing/ui_test_kit.ts";
import { FakeUiDocument } from "../testing/fake_dom.ts";

Deno.test("set before attach: the attribute is written before queued Screens and mounts attach", () => {
  const { game } = createTestUi({ document: null });
  try {
    const document = new FakeUiDocument();
    const { ui, internal, root } = createDetachedUi(game, document);
    const seen: (string | null)[] = [];
    const probe = document.createElement("div");
    ui.mount("center", probe);
    ui.screens.push(defineScreen({
      name: "reduceTest",
      doc: "Records the root attribute at mount.",
      mount() {
        seen.push(root.getAttribute("data-toy-reduce-motion"));
      },
    }));
    internal.setReduceMotion(true);
    internal.attachOverlay(root, null);
    assertEquals(root.getAttribute("data-toy-reduce-motion"), "true");
    assert(ui.reduceMotion);
    assertEquals(seen, ["true"], "the first Screen mounted with reduced motion already set");
    assert(probe.isConnected);
    ui.screens.clear();
  } finally {
    game.stop();
  }
});

Deno.test("on, then off: ui.reduceMotion follows at once, the attribute in the next flush", () => {
  const { game } = createTestUi({ document: null });
  try {
    const document = new FakeUiDocument();
    const { ui, internal, root } = createDetachedUi(game, document);
    internal.attachOverlay(root, null);
    assertEquals(root.getAttribute("data-toy-reduce-motion"), "false");
    internal.setReduceMotion(true);
    assert(ui.reduceMotion);
    internal.flushFrame();
    assertEquals(root.getAttribute("data-toy-reduce-motion"), "true");
    internal.setReduceMotion(false);
    assertFalse(ui.reduceMotion);
    internal.flushFrame();
    assertEquals(root.getAttribute("data-toy-reduce-motion"), "false");
  } finally {
    game.stop();
  }
});

Deno.test("BASE_CSS: reduced motion keys off the root attribute only and swaps bounce for 120 ms fades", () => {
  assertFalse(BASE_CSS.includes("prefers-reduced-motion"));
  const reduced = BASE_CSS.split("\n").filter((line) =>
    line.includes('data-toy-reduce-motion="true"')
  );
  assert(reduced.length > 0);
  for (const line of reduced) {
    assert(line.startsWith("[data-toyart-overlay][data-toy-reduce-motion"), line);
  }
  assert(BASE_CSS.includes("animation: toy-fade-in 120ms linear both"));
  assert(BASE_CSS.includes("animation: toy-fade-out 120ms linear both"));
});
