/**
 * World-anchored UI (UI-07, M05 contract §7.2) with a fake projector: the Entity form (default
 * offset above the head) and the position form (fixed and a moving selector), measuring before the
 * first show, alignment, 0.25 px rounding with writes only on change, clamping into the safe area,
 * hiding behind the camera (or keeping the last point), occlusion, despawn disposal, remeasuring
 * after a locale change, headless without a projector, and TAE9405.
 *
 * @module
 */

import { assert, assertEquals, assertFalse, assertThrows } from "@std/assert";
import { isToyArtError, type Vec3 } from "@toyart/core";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { FakeProjector } from "../testing/fake_projector.ts";
import type { FakeUiElement } from "../testing/fake_dom.ts";

function setup(options: { projector?: boolean } = {}) {
  const test = createTestUi();
  const internal = uiRuntimeInternal(test.ui);
  const projector = new FakeProjector();
  if (options.projector !== false) internal.setProjector(projector);
  const flush = () => internal.flushFrame();
  const element = (width = 20, height = 10): FakeUiElement => {
    const created = test.document!.createElement("div");
    created.rect = { left: 0, top: 0, width, height };
    return created;
  };
  const position = (element: FakeUiElement) => [
    element.style.getPropertyValue("--toy-anchor-x"),
    element.style.getPropertyValue("--toy-anchor-y"),
  ];
  return { ...test, internal, projector, flush, element, position };
}

Deno.test("an Entity anchor follows its projection, 1.2 m above the origin by default, bottom-centered", () => {
  const { game, ui, flush, element, position } = setup();
  try {
    const toy = game.world.spawn({ transform: { position: { x: 2, y: 0, z: 0 } } });
    const label = element(20, 10);
    const anchor = ui.anchor(label, { entity: toy });
    assertEquals(label.parentElement, ui.layer("world"), "mounted into the world layer");
    assert(label.hasAttribute("hidden"));
    flush(); // projects, reveals for measuring (still invisible)
    assertFalse(anchor.visible);
    assertEquals(label.style.getPropertyValue("visibility"), "hidden");
    flush(); // measured: placed and shown
    assert(anchor.visible);
    assertFalse(label.hasAttribute("hidden"));
    assertEquals(label.style.getPropertyValue("visibility"), "");
    // x = 400 + 2 m · 10 px − width / 2; y = 300 − 1.2 m · 10 px − height
    assertEquals([anchor.x, anchor.y], [410, 278]);
    assertEquals(position(label), ["410px", "278px"]);
  } finally {
    game.stop();
  }
});

Deno.test("positions round to 0.25 px and are written only when the rounded value changes", () => {
  const { game, ui, flush, element } = setup();
  try {
    const toy = game.world.spawn({ transform: { position: { x: 0, y: 0, z: 0 } } });
    const label = element(0, 0);
    const anchor = ui.anchor(label, { entity: toy, offset: { x: 0, y: 0, z: 0 } });
    flush();
    flush();
    const writes = label.writes.style;
    toy.transform!.position.x = 0.001; // 0.01 px: rounds to the same 0.25 px step
    flush();
    assertEquals(label.writes.style, writes);
    toy.transform!.position.x = 0.0137; // 0.137 px → 0.25 px
    flush();
    assertEquals(anchor.x, 400.25);
    assertEquals(label.writes.style, writes + 1, "only the x axis changed");
    flush();
    assertEquals(label.writes.style, writes + 1);
  } finally {
    game.stop();
  }
});

Deno.test("position form: a fixed point, and a selector re-read every flush (a moving hit point)", () => {
  const { game, ui, flush, element } = setup();
  try {
    const fixed = ui.anchor(element(0, 0), { position: { x: 1, y: 1, z: 0 }, align: "center" });
    const hit: Vec3 = { x: 0, y: 0, z: 0 };
    const moving = ui.anchor(element(10, 10), { position: () => hit, align: "center" });
    flush();
    flush();
    assertEquals([fixed.x, fixed.y], [410, 290], "no default offset for positions");
    assertEquals([moving.x, moving.y], [395, 295]);
    hit.x = -3;
    hit.y = 2;
    flush();
    assertEquals([moving.x, moving.y], [365, 275]);
  } finally {
    game.stop();
  }
});

Deno.test("clamp keeps the element inside the Overlay minus the safe-area padding and the margin", () => {
  const { game, ui, flush, element, document } = setup();
  try {
    const root = document!.querySelectorAll("[data-toyart-overlay]")[0];
    root.rect = { left: 100, top: 50, width: 800, height: 600 };
    (ui.slot("top-left") as FakeUiElement).rect = { left: 112, top: 97, width: 100, height: 40 };
    (ui.slot("bottom-right") as FakeUiElement).rect = {
      left: 788,
      top: 576,
      width: 100,
      height: 40,
    };
    const far = ui.anchor(element(40, 20), {
      position: { x: 100, y: -100, z: 0 },
      clamp: { marginPx: 4 },
    });
    const free = ui.anchor(element(40, 20), { position: { x: 100, y: -100, z: 0 } });
    flush();
    flush();
    // box: left 12, top 47, right 788, bottom 566 (Overlay px); minus size and margin
    assertEquals([far.x, far.y], [788 - 40 - 4, 566 - 20 - 4]);
    assertEquals([free.x, free.y], [400 + 1000 - 20, 300 + 1000 - 20], "unclamped by default");
  } finally {
    game.stop();
  }
});

Deno.test("behind the camera hides by default; hideBehindCamera false keeps the last point", () => {
  const { game, ui, flush, element } = setup();
  try {
    const point: Vec3 = { x: 0, y: 0, z: 0 };
    const hiding = element(0, 0);
    const keeping = element(0, 0);
    const hidden = ui.anchor(hiding, { position: () => point });
    const kept = ui.anchor(keeping, { position: () => point, hideBehindCamera: false });
    flush();
    flush();
    assert(hidden.visible && kept.visible);
    point.z = 100; // behind
    point.x = 5;
    flush();
    assertFalse(hidden.visible);
    assert(hiding.hasAttribute("hidden"));
    assert(kept.visible);
    assertEquals([kept.x, kept.y], [400, 300], "the last projected point");
    point.z = 0;
    flush();
    assert(hidden.visible);
    assertFalse(hiding.hasAttribute("hidden"));
    assertEquals(hidden.x, 450);
  } finally {
    game.stop();
  }
});

Deno.test("occluded is asked once per Frame with the World Position (and the Entity); true hides", () => {
  const { game, ui, flush, element } = setup();
  try {
    const toy = game.world.spawn({ transform: { position: { x: 1, y: 2, z: 3 } } });
    const calls: [Vec3, number | null][] = [];
    let blocked = false;
    const anchor = ui.anchor(element(0, 0), {
      entity: toy,
      occluded: (position, _world, entity) => {
        calls.push([{ ...position }, entity?.id ?? null]);
        return blocked;
      },
    });
    flush();
    flush();
    assert(anchor.visible);
    assertEquals(calls.length, 2);
    assertEquals(calls[0], [{ x: 1, y: 3.2, z: 3 }, toy.id]);
    blocked = true;
    flush();
    assertFalse(anchor.visible);
  } finally {
    game.stop();
  }
});

Deno.test("a despawned Entity disposes its anchor and removes the element; dispose is idempotent", () => {
  const { game, ui, flush, element, projector } = setup();
  try {
    const toy = game.world.spawn({ transform: { position: { x: 0, y: 0, z: 0 } } });
    const label = element();
    const anchor = ui.anchor(label, { entity: toy });
    flush();
    flush();
    game.world.despawn(toy);
    flush();
    assertFalse(anchor.visible);
    assertFalse(label.isConnected);
    const calls = projector.calls;
    flush();
    assertEquals(projector.calls, calls, "no longer projected");
    anchor.dispose();
    const other = element();
    const positioned = ui.anchor(other, { position: { x: 0, y: 0, z: 0 } });
    positioned.dispose();
    positioned.dispose();
    assertFalse(other.isConnected);
  } finally {
    game.stop();
  }
});

Deno.test("an Entity without a render object stays hidden", () => {
  const { game, ui, flush, element, projector } = setup();
  try {
    const toy = game.world.spawn({ transform: { position: { x: 0, y: 0, z: 0 } } });
    projector.unrendered.add(toy.id);
    const anchor = ui.anchor(element(), { entity: toy });
    flush();
    flush();
    assertFalse(anchor.visible);
  } finally {
    game.stop();
  }
});

Deno.test("the size is measured once, and again after a locale change", () => {
  const { game, ui, flush, element } = setup();
  try {
    ui.localization.addTable({
      type: "stringTable",
      formatVersion: 1,
      id: "data.strings-anchor-de",
      locale: "de",
      strings: {},
    });
    const label = element(20, 10);
    const anchor = ui.anchor(label, { position: { x: 0, y: 0, z: 0 } });
    flush();
    flush();
    assertEquals(anchor.x, 390);
    label.rect = { left: 0, top: 0, width: 60, height: 10 }; // longer German text
    flush();
    assertEquals(anchor.x, 390, "the cached size stays");
    ui.localization.setLocale("de");
    flush();
    assertEquals(anchor.x, 390, "the new text is written in this flush's write pass");
    flush();
    assertEquals(anchor.x, 370, "remeasured in the read pass of the flush after the text changed");
  } finally {
    game.stop();
  }
});

Deno.test("headless without a projector: anchors stay hidden and the logic still runs", () => {
  const { game, ui, flush, element } = setup({ projector: false });
  try {
    const label = element();
    const anchor = ui.anchor(label, { position: { x: 0, y: 0, z: 0 } });
    flush();
    flush();
    assertFalse(anchor.visible);
    assert(label.hasAttribute("hidden"));
  } finally {
    game.stop();
  }
});

Deno.test("TAE9405: neither or both of entity and position, or a negative clamp margin", () => {
  const { game, ui, element } = setup();
  try {
    const toy = game.world.spawn({ transform: {} });
    for (
      const options of [
        {},
        { entity: toy, position: { x: 0, y: 0, z: 0 } },
        { position: { x: 0, y: 0, z: 0 }, clamp: { marginPx: -1 } },
      ]
    ) {
      const error = assertThrows(() => ui.anchor(element(), options));
      assert(isToyArtError(error) && error.code === "TAE9405", JSON.stringify(options));
    }
  } finally {
    game.stop();
  }
});

Deno.test("an element anchored after the first flush is localized (data-toy-text) and stops on dispose", () => {
  const { game, ui, flush, element } = setup();
  try {
    flush();
    flush();
    const bubble = element(20, 10);
    const span = ui.document!.createElement("span");
    span.setAttribute("data-toy-text", "menu.resume");
    bubble.append(span);
    const anchor = ui.anchor(bubble, { position: { x: 0, y: 0, z: 0 } });
    flush();
    flush();
    assertEquals(span.textContent, ui.localization.t("menu.resume"));
    assert(span.textContent !== "");
    anchor.dispose();
  } finally {
    game.stop();
  }
});

Deno.test("after a locale switch the anchor is measured with the new text", () => {
  const { game, ui, flush } = setup();
  try {
    ui.localization.addTable({
      type: "stringTable",
      formatVersion: 1,
      id: "data.strings-anchor-text-de",
      locale: "de",
      strings: { "anchor.label": "Sprache" },
    });
    ui.localization.addTable({
      type: "stringTable",
      formatVersion: 1,
      id: "data.strings-anchor-text-en",
      locale: "en",
      strings: { "anchor.label": "Language" },
    });
    const label = ui.document!.createElement("div") as FakeUiElement;
    label.setAttribute("data-toy-text", "anchor.label");
    // A rect that follows the text, like a browser layout: 20 px + 10 px per character.
    Object.defineProperty(label, "rect", {
      get: () => ({
        left: 0,
        top: 0,
        width: 20 + 10 * (label.textContent ?? "").length,
        height: 10,
      }),
      set: () => {},
    });
    const anchor = ui.anchor(label, { position: { x: 0, y: 0, z: 0 } });
    for (let i = 0; i < 3; i++) flush();
    assertEquals(label.textContent, "Language");
    assertEquals(anchor.x, 400 - 100 / 2);
    ui.localization.setLocale("de");
    flush();
    flush();
    assertEquals(label.textContent, "Sprache");
    assertEquals(anchor.x, 400 - 90 / 2, "the German text's width");
  } finally {
    game.stop();
  }
});
