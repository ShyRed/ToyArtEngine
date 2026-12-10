/**
 * Browser UI wiring (M05 §16.1, §16.3, §19.1 UI-01) on fakes: the Overlay attaches into the root,
 * the `KeyboardScope` names the `modal` and `dev` layers and the Level fade drives the `fade` layer; debug keys are reserved while resolved `debug` is on (F1 with
 * the editor); a pointer-lock exit the Player caused opens the `openOn` Screen while an
 * engine-caused one or another container's does not; fullscreen exits and window blur reach their
 * sources. The dev keys are tested in `dev_keys_test.ts`.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import type { KeyCode } from "@toyart/input";
import { defineScreen } from "@toyart/ui";
import { createDetachedUi, createTestUi } from "../../../ui/src/testing/ui_test_kit.ts";
import type { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import type { HeadlessGame } from "../game.ts";
import { createLevelFade, type FadeElement, LEVEL_FADE_SLOT } from "./level_fade.ts";
import { attachUiWiring, type ListenerTarget } from "./ui_wiring.ts";

setLogLevel("physics", "error"); // un-started test Games warn TAE6001 on every Tick

/** A page `window` / `document` stand-in with listeners, pointer lock and fullscreen state. */
class FakePage implements ListenerTarget {
  readonly listeners = new Map<string, Set<(event: Event) => void>>();
  pointerLockElement: unknown = null;
  fullscreenElement: unknown = null;
  exits = 0;
  addEventListener(type: string, listener: (event: Event) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string, init: Record<string, unknown> = {}): { defaultPrevented: boolean } {
    const event = {
      type,
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
      ...init,
    };
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event as never);
    return event;
  }
  exitPointerLock(): void {
    this.exits += 1;
  }
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

/** Who reserves `control` (a reserved conflict when rebinding `jump` to it), or null. */
function reservedBy(game: HeadlessGame, control: KeyCode): string | null {
  return game.input.bindings.conflicts("jump", control).find((c) => c.kind === "reserved")
    ?.reservedBy ?? null;
}

const pause = defineScreen({
  name: "pause",
  doc: "Wiring test pause Screen.",
  mount(host) {
    host.element.append(host.ui.document!.createElement("button"));
  },
});

/** A headless Game, a detached ui runtime on a fake root inside a fake container, and the page. */
function setup() {
  const { game } = createTestUi({ document: null });
  const fake = createTestUi().document as FakeUiDocument;
  const { ui, root } = createDetachedUi(game, fake);
  const container = fake.createElement("div");
  fake.body.append(container);
  container.append(root);
  const page = new FakePage();
  return { game, ui, root, container, page, document: fake };
}

Deno.test("the Overlay attaches into the root; the keyboard scope and the fade use their layers", () => {
  const { game, ui, root, container, page } = setup();
  try {
    const wiring = attachUiWiring({
      world: game.world,
      ui,
      root,
      container,
      window: page,
      document: page,
      projector: null,
      debugKeys: false,
      editor: false,
    });
    assertEquals(ui.attached, true);
    assertEquals(wiring.layer("modal"), ui.layer("modal"));
    assertEquals(wiring.keyboardScope.menuLayer(), ui.layer("modal") as unknown as Element);
    assertEquals(wiring.keyboardScope.devLayer(), ui.layer("dev") as unknown as Element);
    assert(root.contains(wiring.layer("touch")), "the touch layer is inside the Overlay root");

    const fadeLayer = wiring.layer("fade");
    const fade = createLevelFade(game.world, fadeLayer as unknown as FadeElement);
    assertEquals(fadeLayer.getAttribute("data-toyart-slot"), LEVEL_FADE_SLOT);
    fade.dispose();

    wiring.detach();
    assertEquals(ui.attached, false);
    assertEquals(page.count("pointerlockchange") + page.count("fullscreenchange"), 0);
    assertEquals(page.count("blur"), 0);
  } finally {
    game.stop();
  }
});

Deno.test("debug keys are reserved while debug is on (F1 with the editor) and released on detach", () => {
  const { game, ui, root, container, page } = setup();
  try {
    const wiring = attachUiWiring({
      world: game.world,
      ui,
      root,
      container,
      window: page,
      document: page,
      projector: null,
      debugKeys: true,
      editor: true,
    });
    assertEquals(reservedBy(game, "F3"), "debugOverlay");
    assertEquals(reservedBy(game, "F4"), "physicsDebug");
    assertEquals(reservedBy(game, "F1"), "editor");
    wiring.detach();
    assertEquals((["F1", "F3", "F4"] as const).map((key) => reservedBy(game, key)), [
      null,
      null,
      null,
    ]);
  } finally {
    game.stop();
  }
});

Deno.test("pointer-lock exits: the Player's opens the openOn Screen, the engine's and others' do not", () => {
  const { game, ui, root, container, page, document } = setup();
  try {
    const wiring = attachUiWiring({
      world: game.world,
      ui,
      root,
      container,
      window: page,
      document: page,
      projector: null,
      debugKeys: false,
      editor: false,
    });
    ui.screens.openOn("pause", pause, { touchButton: false, onWindowBlur: true });
    const canvas = document.createElement("canvas");
    container.append(canvas);
    const elsewhere = document.createElement("canvas");
    document.body.append(elsewhere);

    // Another Game's lock ends: nothing opens.
    page.pointerLockElement = elsewhere;
    page.fire("pointerlockchange");
    page.pointerLockElement = null;
    page.fire("pointerlockchange");
    assertEquals(ui.screens.names, []);

    // The engine exits the lock (the dev console opening): ignored.
    page.pointerLockElement = canvas;
    page.fire("pointerlockchange");
    wiring.exitPointerLock();
    assertEquals(page.exits, 1);
    page.pointerLockElement = null;
    page.fire("pointerlockchange");
    assertEquals(ui.screens.names, []);

    // The Player presses Escape under pointer lock: the pause Screen opens.
    page.pointerLockElement = canvas;
    page.fire("pointerlockchange");
    page.pointerLockElement = null;
    page.fire("pointerlockchange");
    assertEquals(ui.screens.names, ["pause"]);
    ui.screens.clear();

    // Leaving fullscreen (the container's page) and window blur reach their sources too.
    page.fullscreenElement = document.documentElement;
    page.fire("fullscreenchange");
    page.fullscreenElement = null;
    page.fire("fullscreenchange");
    assertEquals(ui.screens.names, ["pause"]);
    ui.screens.clear();
    page.fire("blur");
    assertEquals(ui.screens.names, ["pause"]);
    ui.screens.clear();
    wiring.detach();
  } finally {
    game.stop();
  }
});
