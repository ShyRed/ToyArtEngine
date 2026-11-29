/**
 * The Preact binding (UI-03, M05 §14) without a DOM: `boundSignal` changes exactly once per flush
 * while its value changes every Tick and freezes after `dispose`; `useBound` re-renders once per
 * flush with a change and releases its Bound on unmount; `mountPreact` with an element target
 * replaces the element's children, unrenders on unmount and is idempotent; hooks outside a
 * UiProvider throw TAE9409.
 *
 * Components here render `null`, so the fake render root needs no DOM operations.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { definePlugin, defineResource, defineSystem, setLogLevel, type World } from "@toyart/core";
import { h, render } from "preact";
import type { UiElement } from "@toyart/ui";
import { createTestUi } from "../src/testing/ui_test_kit.ts";
import { boundSignal, mountPreact, useBound, useUi } from "./mod.ts";

declare module "@toyart/engine" {
  interface ResourceTypes {
    preactCounter: { value: number; reads: number };
  }
}

/** A Resource incremented every Tick. */
const counterPlugin = definePlugin({
  name: "preactCounter",
  doc: "A counter incremented every Tick (adapter tests).",
  resources: [
    defineResource("preactCounter", {
      doc: "Counter.",
      create: () => ({ value: 0, reads: 0 }),
    }),
  ],
  systems: {
    count: defineSystem({
      phase: "tick",
      doc: "Increments the counter.",
      run: (world: World) => void (world.resource("preactCounter").value += 1),
    }),
  },
});

/** A render root Preact accepts for trees that render `null` (no DOM operations happen). */
class FakeRenderRoot {
  readonly nodeType = 1;
  readonly namespaceURI = "http://www.w3.org/1999/xhtml";
  readonly childNodes: unknown[] = [];
  readonly firstChild = null;
  readonly ownerDocument = {};
  replaced = 0;
  replaceChildren(): void {
    this.replaced += 1;
  }
}

/** Lets Preact's debounced re-render (a microtask) run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) await Promise.resolve();
}

function quietTestUi() {
  setLogLevel("physics", "error"); // un-started test Games warn TAE6001 on every Tick
  setLogLevel("core", "error");
  return createTestUi({ plugins: [counterPlugin] });
}

Deno.test("boundSignal changes once per flush with per-Tick changes and freezes after dispose", () => {
  const { game, ui } = quietTestUi();
  try {
    const bound = ui.bind((world) => world.resource("preactCounter").value);
    const mirror = boundSignal(bound);
    const seen: number[] = [];
    const stop = mirror.subscribe((value) => seen.push(value));
    for (let frame = 0; frame < 5; frame++) game.step(3); // three changes per Frame
    assertEquals(seen, [0, 3, 6, 9, 12, 15], "the initial value, then one value per flush");
    bound.dispose();
    game.step(3);
    assertEquals(mirror.value, 15, "a disposed Bound freezes its signal");
    stop();
  } finally {
    game.stop();
  }
});

Deno.test("useBound re-renders once per changed flush and disposes its Bound on unmount", async () => {
  const { game, ui } = quietTestUi();
  try {
    const renders: number[] = [];
    let evaluations = 0;
    const Probe = () => {
      const value = useBound((world) => {
        evaluations += 1;
        return Math.floor(world.resource("preactCounter").value / 6);
      });
      renders.push(value);
      return null;
    };
    const root = new FakeRenderRoot();
    const unmount = mountPreact(ui, root as unknown as UiElement, h(Probe, {}));
    assertEquals(root.replaced, 1, "an element target's children are replaced");
    assertEquals(renders, [0]);
    for (let frame = 0; frame < 4; frame++) {
      game.step(3);
      await settle();
    }
    // Counter 3, 6, 9, 12 → value 0, 1, 1, 2: renders only in the Frames where it changed.
    assertEquals(renders, [0, 1, 2]);
    unmount();
    unmount(); // idempotent
    const before = evaluations;
    game.step(3);
    await settle();
    assertEquals(evaluations, before, "the unmounted component's Bound is no longer evaluated");
    assertEquals(renders, [0, 1, 2]);
  } finally {
    game.stop();
  }
});

Deno.test("useUi and useBound outside a UiProvider throw TAE9409", () => {
  function Orphan() {
    useUi();
    return null;
  }
  function OrphanBound() {
    useBound(() => 1);
    return null;
  }
  for (const component of [Orphan, OrphanBound]) {
    const root = new FakeRenderRoot();
    const error = assertThrows(() => render(h(component, {}), root as unknown as Element));
    assertEquals((error as { code?: string }).code, "TAE9409");
  }
});
