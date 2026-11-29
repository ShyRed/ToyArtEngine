/**
 * `ui.announce` (UI-12, M05 contract §12.2): texts go to the polite region, `assertive` ones to the
 * `role="alert"` region, at most one write per region per flush (the texts of one flush joined with
 * ". "), an identical text within 1 s of real time is coalesced, nothing is visible, and announcing
 * is a no-op without regions.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { ANNOUNCE_COALESCE_S, createAnnouncer } from "./announcer.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { advanceFrames, createTestUi } from "../testing/ui_test_kit.ts";
import { FakeUiDocument, type FakeUiElement } from "../testing/fake_dom.ts";

function regions() {
  const document = new FakeUiDocument();
  const polite = document.createElement("div");
  const assertive = document.createElement("div");
  const announcer = createAnnouncer();
  announcer.attach(polite, assertive);
  return { announcer, polite, assertive };
}

Deno.test("one write per region per flush; the texts of a flush are joined", () => {
  const { announcer, polite, assertive } = regions();
  announcer.announce("Saved");
  announcer.announce("Gear found");
  announcer.announce("Low health", { assertive: true });
  announcer.write();
  assertEquals([polite.textContent, polite.writes.text], ["Saved. Gear found", 1]);
  assertEquals([assertive.textContent, assertive.writes.text], ["Low health", 1]);
  announcer.write();
  assertEquals(
    [polite.writes.text, assertive.writes.text],
    [1, 1],
    "nothing queued, nothing written",
  );
});

Deno.test("an identical text within 1 s of real time is coalesced; after it, it is spoken again", () => {
  const { announcer, polite } = regions();
  announcer.announce("Gear found");
  announcer.write();
  announcer.advance({ realDelta: ANNOUNCE_COALESCE_S / 2 });
  announcer.announce("Gear found");
  announcer.write();
  assertEquals(polite.writes.text, 1);
  announcer.advance({ realDelta: ANNOUNCE_COALESCE_S / 2 });
  announcer.announce("Gear found");
  announcer.write();
  assertEquals(polite.writes.text, 2);
  announcer.announce("Gear found");
  announcer.announce("Gear found");
  announcer.write();
  assertEquals(polite.writes.text, 2, "twice in one flush is once");
});

Deno.test("without regions announcing is a no-op; detaching drops queued texts", () => {
  const announcer = createAnnouncer();
  announcer.announce("lost");
  announcer.write();
  const { announcer: attached, polite } = regions();
  attached.announce("queued");
  attached.attach(null, null);
  attached.write();
  assertEquals(polite.textContent, "");
});

Deno.test("ui.announce writes the Overlay regions in the flush; the coalescing clock runs on realDelta", async () => {
  const { game, ui } = createTestUi();
  try {
    await game.start();
    const polite = ui.layer("toast")!.querySelector(
      '[data-toy-announce="polite"]',
    ) as FakeUiElement;
    const assertive = ui.layer("toast")!.querySelector(
      '[data-toy-announce="assertive"]',
    ) as FakeUiElement;
    ui.announce("Paused");
    ui.announce("Danger", { assertive: true });
    assertEquals(polite.textContent, "", "not before the flush");
    uiRuntimeInternal(ui).flushFrame();
    assertEquals([polite.textContent, assertive.textContent], ["Paused", "Danger"]);
    ui.announce("Paused");
    advanceFrames(game, 1);
    assertEquals(polite.writes.text, 1, "coalesced");
    advanceFrames(game, 70); // > 1 s of real time
    ui.announce("Paused");
    advanceFrames(game, 1);
    assertEquals(polite.writes.text, 2);
  } finally {
    game.stop();
  }
});
