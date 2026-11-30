/**
 * The Overlay (UI-01, M05 contract §4.1, §4.2): the exact structure and z-order of layers and the
 * eleven Overlay Slots, content-sized `toast` and `dev` layers, the two live regions present and
 * empty at attach, the root attributes (and their updates in the write pass), mounts by `order`,
 * the mount queue before attach (after queued Screens), idempotent unmount (also of a queued
 * node), localization of mounted elements, headless with and without a document, and TAE9404.
 *
 * @module
 */

import { assert, assertEquals, assertFalse, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { BASE_CSS } from "./base_css.ts";
import { OVERLAY_SLOTS } from "./slot_names.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createDetachedUi, createTestUi } from "../testing/ui_test_kit.ts";
import { FakeUiDocument, type FakeUiElement } from "../testing/fake_dom.ts";

function rootOf(document: FakeUiDocument): FakeUiElement {
  return document.querySelectorAll("[data-toyart-overlay]")[0];
}

Deno.test("structure: style first, then the seven layers in z-order with the slots inside", () => {
  const { game, ui, document } = createTestUi();
  try {
    const root = rootOf(document!);
    assertEquals(
      root.children.map((child) => child.getAttribute("data-toy-layer") ?? child.tagName),
      ["STYLE", "world", "hud", "touch", "fade", "modal", "toast", "dev", "editor"],
    );
    assertEquals(root.children[0].getAttribute("data-toyart-ui"), "");
    assertEquals(root.children[0].textContent, BASE_CSS);
    const hud = ui.layer("hud") as FakeUiElement;
    assert(hud.classList.contains("toy-slots"));
    assertEquals(
      hud.children.map((slot) => slot.getAttribute("data-toy-slot")),
      OVERLAY_SLOTS.slice(0, 9),
    );
    assertEquals(ui.slot("modal"), ui.layer("modal"), "the modal slot is its own layer");
    assertEquals(ui.layer("fade")!.getAttribute("data-toyart-slot"), "engine-fade");
    const toastLayer = ui.layer("toast") as FakeUiElement;
    assertEquals(toastLayer.children[0], ui.slot("toast"));
    for (const name of OVERLAY_SLOTS) assert(ui.slot(name) !== null, name);
  } finally {
    game.stop();
  }
});

Deno.test("the live regions exist empty at attach, outside every layer that becomes inert", () => {
  const { game, ui, document } = createTestUi();
  try {
    const regions = rootOf(document!).querySelectorAll("[data-toy-announce]");
    assertEquals(regions.map((region) => region.getAttribute("data-toy-announce")), [
      "polite",
      "assertive",
    ]);
    assertEquals(regions[0].getAttribute("aria-live"), "polite");
    assertEquals(regions[1].getAttribute("role"), "alert");
    for (const region of regions) {
      assertEquals(region.textContent, "");
      assert(region.classList.contains("toy-visually-hidden"));
      assertEquals(region.parentElement, ui.layer("toast"));
      assertFalse(ui.slot("toast")!.contains(region), "the toast slot has no live-region role");
    }
  } finally {
    game.stop();
  }
});

Deno.test("the toast and dev layers are content-sized stacks in BASE_CSS; the others cover the Overlay", () => {
  const rule = (selector: string) => {
    const start = BASE_CSS.indexOf(`${selector} {`);
    assert(start >= 0, selector);
    return BASE_CSS.slice(start, BASE_CSS.indexOf("}", start));
  };
  const toast = rule('[data-toyart-overlay] [data-toy-layer="toast"]');
  assert(toast.includes("inset: auto auto 0 50%") && toast.includes("width: max-content"));
  const dev = rule('[data-toyart-overlay] [data-toy-layer="dev"]');
  assert(dev.includes("auto auto") && dev.includes("overflow-y: auto"));
  assert(
    BASE_CSS.includes('[data-toyart-overlay] [data-toy-layer="dev"]:empty { display: none; }'),
  );
  assert(rule("[data-toyart-overlay] [data-toy-layer]").includes("inset: 0"));
  const zIndex = ["world", "hud", "touch", "fade", "modal", "toast", "dev", "editor"].map((layer) =>
    Number(/z-index: (\d+)/.exec(rule(`[data-toyart-overlay] [data-toy-layer="${layer}"]`))![1])
  );
  assertEquals(zIndex, [1, 2, 3, 4, 5, 6, 7, 8]);
});

Deno.test("root attributes: written at attach, then updated in the write pass only on change", () => {
  const { game, ui, document } = createTestUi();
  try {
    const root = rootOf(document!);
    assert(root.classList.contains("toy-overlay"));
    assertEquals(root.getAttribute("lang"), ui.localization.locale);
    assertEquals(root.getAttribute("data-toy-device"), game.input.defaultDevice);
    assertEquals(root.getAttribute("data-toy-touch-controls"), "false");
    assertEquals(root.getAttribute("data-toy-reduce-motion"), "false");
    const writes = root.writes.attributes;
    uiRuntimeInternal(ui).flushFrame();
    uiRuntimeInternal(ui).flushFrame();
    assertEquals(root.writes.attributes, writes, "nothing changed, nothing written");
    uiRuntimeInternal(ui).setReduceMotion(true);
    assertEquals(root.getAttribute("data-toy-reduce-motion"), "false", "not before the flush");
    assert(ui.reduceMotion);
    uiRuntimeInternal(ui).flushFrame();
    assertEquals(root.getAttribute("data-toy-reduce-motion"), "true");
  } finally {
    game.stop();
  }
});

Deno.test("mount appends after the nodes there, or by ascending order; unmount is idempotent", () => {
  const { game, ui, document } = createTestUi();
  try {
    const node = (id: string) => {
      const element = document!.createElement("div");
      element.id = id;
      return element;
    };
    const slot = ui.slot("bottom") as FakeUiElement;
    ui.mount("bottom", node("a"));
    const unmountB = ui.mount("bottom", node("b"), { order: 5 });
    ui.mount("bottom", node("c"));
    ui.mount("bottom", node("d"), { order: -1 });
    ui.mount("bottom", node("e"), { order: 5 });
    assertEquals(slot.children.map((child) => child.id), ["d", "a", "c", "b", "e"]);
    unmountB();
    unmountB();
    assertEquals(slot.children.map((child) => child.id), ["d", "a", "c", "e"]);
  } finally {
    game.stop();
  }
});

Deno.test("mounted elements are localized when they reach the DOM", () => {
  const { game, ui, document } = createTestUi();
  try {
    ui.localization.addTable({
      type: "stringTable",
      formatVersion: 1,
      id: "data.strings-overlay-test",
      locale: "en",
      strings: { "overlayTest.hello": "Hello" },
    });
    const element = document!.createElement("p");
    element.setAttribute("data-toy-text", "overlayTest.hello");
    ui.mount("center", element);
    assertEquals(element.textContent, "Hello");
  } finally {
    game.stop();
  }
});

Deno.test("before attach: mounts queue and attach after the structure (and after queued Screens)", () => {
  const { game } = createTestUi({ document: null });
  try {
    const document = new FakeUiDocument();
    const { ui, internal, root } = createDetachedUi(game, document);
    assertFalse(ui.attached);
    assertEquals([ui.slot("top"), ui.layer("world")], [null, null]);
    const kept = document.createElement("span");
    const dropped = document.createElement("span");
    ui.mount("top", kept);
    const unmount = ui.mount("top", dropped);
    unmount(); // drops the still-queued node
    assertFalse(kept.isConnected);
    internal.attachOverlay(root, null);
    assert(ui.attached);
    assertEquals((ui.slot("top") as FakeUiElement).children, [kept]);
    assertFalse(dropped.isConnected);
    internal.detachOverlay();
    assertFalse(ui.attached);
    assertEquals([root.children.length, kept.isConnected], [0, false]);
  } finally {
    game.stop();
  }
});

Deno.test("headless without a document: never attached, mounts are no-ops, slots and layers null", () => {
  const { game, ui } = createTestUi({ document: null });
  try {
    assertEquals([ui.attached, ui.document, ui.slot("top-left"), ui.layer("dev")], [
      false,
      null,
      null,
      null,
    ]);
    const unmount = ui.mount("top-left", { isConnected: false, parentElement: null });
    unmount();
    unmount();
    ui.announce("nobody listens");
    uiRuntimeInternal(ui).flushFrame();
  } finally {
    game.stop();
  }
});

Deno.test("TAE9404: an unknown slot throws and lists the eleven names", () => {
  const { game, ui, document } = createTestUi();
  try {
    const error = assertThrows(() => ui.mount("hud-top" as never, document!.createElement("div")));
    assert(isToyArtError(error) && error.code === "TAE9404");
    for (const name of OVERLAY_SLOTS) assert(error.message.includes(name), name);
  } finally {
    game.stop();
  }
});

Deno.test("a locale switch writes the root's lang once in its flush (one writer, I1)", () => {
  const { game, ui, document } = createTestUi();
  try {
    ui.localization.addTable({
      type: "stringTable",
      formatVersion: 1,
      id: "data.strings-lang-de",
      locale: "de",
      strings: {},
    });
    const root = rootOf(document!);
    uiRuntimeInternal(ui).flushFrame();
    const writes = root.writes.attributes;
    ui.localization.setLocale("de");
    uiRuntimeInternal(ui).flushFrame();
    assertEquals(root.getAttribute("lang"), "de");
    assertEquals(root.writes.attributes, writes + 1);
  } finally {
    game.stop();
  }
});
