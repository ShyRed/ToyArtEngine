/**
 * `data-toy-quality` on the Overlay root (M22 contract §1 invariant 5): written on the first flush,
 * rewritten when the Quality changes, removed on stop.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import type { QualityLevel } from "@toyart/render";
import { FakeUiDocument } from "../../ui/src/testing/fake_dom.ts";
import { createGame } from "./create_game.ts";
import { QUALITY_ATTRIBUTE, writeQualityAttribute } from "./quality_attribute.ts";

Deno.test("the Overlay root carries the current Quality until stopped", () => {
  const document = new FakeUiDocument();
  const game = createGame({ headless: true, ui: { document } });
  try {
    let quality: QualityLevel = "low";
    const stop = writeQualityAttribute(game.ui, () => quality);
    const root = game.ui.layer("modal")!.parentElement!;
    game.step(1);
    assertEquals(root.getAttribute(QUALITY_ATTRIBUTE), "low");
    quality = "high";
    game.step(1);
    assertEquals(root.getAttribute(QUALITY_ATTRIBUTE), "high");
    stop();
    stop();
    assertEquals(root.hasAttribute(QUALITY_ATTRIBUTE), false);
    quality = "medium";
    game.step(1);
    assertEquals(root.hasAttribute(QUALITY_ATTRIBUTE), false, "a stopped writer stays silent");
  } finally {
    game.stop();
  }
});
