/**
 * Layout positions of the touch view (M18 contract §12.2, §12.5): zones by their top-left fraction
 * of the safe viewport, sticks and buttons centred there but clamped to half their size inside the
 * safe edges, so every control stays inside the insets on a small phone; the menu button's corner
 * reserve for the HUD slot under it and the bottom reserve above the highest shown bottom control.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { fakeOverlay } from "../testing/fakes.ts";
import { DEFAULT_TOUCH_LAYOUTS } from "./default_touch_layouts.ts";
import { resolveTouchLayout } from "./resolve_touch_layout.ts";
import { DEFAULT_TOUCH_LAYOUT_SETTINGS } from "./touch_layout.ts";
import { layoutPosition, mountTouchView } from "./touch_view.ts";

const SAFE_WIDTH = "(100% - var(--toy-safe-left, 0px) - var(--toy-safe-right, 0px))";

Deno.test("a button's centre is clamped inside the safe edges by half its size", () => {
  assertEquals(
    layoutPosition("left", "right", SAFE_WIDTH, { kind: "button", x: 0.95, y: 0.06 }),
    "clamp(calc(var(--toy-safe-left, 0px) + var(--toy-touch-size) / 2), " +
      `calc(var(--toy-safe-left, 0px) + ${SAFE_WIDTH} * 0.95), ` +
      "calc(100% - var(--toy-safe-right, 0px) - var(--toy-touch-size) / 2))",
  );
});

Deno.test("a zone is placed by its top-left fraction without a clamp", () => {
  assertEquals(
    layoutPosition("left", "right", SAFE_WIDTH, { kind: "lookZone", x: 0.5, y: 0 }),
    `calc(var(--toy-safe-left, 0px) + ${SAFE_WIDTH} * 0.5)`,
  );
});

/** Installs a fake `ResizeObserver` for `body` and returns the callbacks it was given. */
function withResizeObserver(
  body: (observers: { callback: () => void; disconnected: boolean }[]) => void,
): void {
  const observers: { callback: () => void; disconnected: boolean }[] = [];
  const globals = globalThis as { ResizeObserver?: unknown };
  const previous = globals.ResizeObserver;
  globals.ResizeObserver = class {
    readonly entry: { callback: () => void; disconnected: boolean };
    constructor(callback: () => void) {
      this.entry = { callback, disconnected: false };
      observers.push(this.entry);
    }
    observe() {}
    disconnect() {
      this.entry.disconnected = true;
    }
  };
  try {
    body(observers);
  } finally {
    globals.ResizeObserver = previous;
  }
}

/** Mounts the topDown layout on a fake Overlay root, as the touch driver does. */
function mountTopDown() {
  const overlay = fakeOverlay();
  const layer = overlay.appendChild(overlay.ownerDocument.createElement("div"));
  Object.defineProperty(layer, "parentElement", { value: overlay });
  const view = mountTouchView(
    layer as unknown as HTMLElement,
    resolveTouchLayout("topDown", DEFAULT_TOUCH_LAYOUTS, DEFAULT_TOUCH_LAYOUT_SETTINGS),
    (control) => control.id,
  );
  view.root.getBoundingClientRect = () =>
    ({ left: 0, top: 20, width: 360, height: 640 }) as DOMRect;
  return { overlay, layer, view };
}

Deno.test("the menu button marks its top corner and writes its bottom edge on the Overlay root", () => {
  withResizeObserver((observers) => {
    const { overlay, layer, view } = mountTopDown();
    const menu = layer.find("data-toy-control", "menu")!;
    assertEquals(menu.getAttribute("data-toy-corner"), "top-right");
    assertEquals(layer.find("data-toy-control", "buttonA")!.getAttribute("data-toy-corner"), null);
    menu.rect = { left: 312, top: 56, width: 48, height: 48 };
    observers[0].callback();
    assertEquals(overlay.style["--toy-touch-menu-bottom"], "84px");
    view.remove();
    assertEquals(overlay.style["--toy-touch-menu-bottom"], undefined);
    assertEquals(observers[0].disconnected, true);
  });
});

Deno.test("the bottom reserve reaches from the layer's bottom to the highest shown control + 8 px", () => {
  withResizeObserver((observers) => {
    const { overlay, layer, view } = mountTopDown();
    const rect = (id: string, top: number, height: number) =>
      layer.find("data-toy-control", id)!.rect = { left: 0, top, width: height, height };
    rect("move", 500, 120);
    rect("buttonA", 520, 72);
    rect("buttonB", 560, 72);
    rect("buttonC", 0, 0); // unbound: hidden
    observers[0].callback();
    assertEquals(overlay.style["--toy-touch-reserve-bottom"], "168px", "660 - 500 + 8");
    rect("move", 0, 0);
    observers[0].callback();
    assertEquals(overlay.style["--toy-touch-reserve-bottom"], "148px", "the stick hidden");
    rect("buttonA", 0, 0);
    rect("buttonB", 0, 0);
    observers[0].callback();
    assertEquals(overlay.style["--toy-touch-reserve-bottom"], undefined, "nothing shown");
    view.remove();
  });
});
