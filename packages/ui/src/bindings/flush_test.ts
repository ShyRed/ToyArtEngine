/**
 * The Frame flush (UI-02, M05 contract §3.4, I1, I2; exit criterion 1): a bound counter whose value
 * changes every Tick updates the DOM at most once per Frame (`step(3)` × 20 gives exactly 20
 * `Text.data` writes with the per-Frame values); an unchanged Bound writes nothing; one flush runs
 * per Frame, `step` and `advance` alike, also during Tick Holds; watchers run in the write pass,
 * after the evaluate pass of every Bound.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { definePlugin, defineResource, defineSystem } from "@toyart/core";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { advanceFrames, createTestUi } from "../testing/ui_test_kit.ts";

declare module "@toyart/engine" {
  interface ResourceTypes {
    flushTestCounter: { value: number };
  }
}

/** A Resource incremented every Tick (the gear count of the exit criterion). */
const counterPlugin = definePlugin({
  name: "flushTestCounter",
  resources: [
    defineResource("flushTestCounter", { doc: "Test counter.", create: () => ({ value: 0 }) }),
  ],
  systems: {
    increment: defineSystem({
      phase: "tick",
      run(world) {
        world.resource("flushTestCounter").value += 1;
      },
    }),
  },
});

Deno.test("exit 1: a counter changed every Tick writes its Text node exactly once per Frame", async () => {
  const { game, ui, document } = createTestUi({ plugins: [counterPlugin] });
  try {
    await game.start();
    const counter = document!.createTextNode("");
    const values: string[] = [];
    const bound = ui.text(counter, (world) => world.resource("flushTestCounter").value, {
      label: "gears",
    });
    bound.watch(() => values.push(counter.data)); // runs after the writer: sees this Frame's text
    const unchanged = document!.createTextNode("");
    const still = ui.text(unchanged, () => "Parts");
    const startTicks = game.time.tick;
    for (let frame = 0; frame < 20; frame++) game.step(3);
    assertEquals(game.time.tick - startTicks, 60, "three Ticks per Frame");
    assertEquals(counter.writes, 20, "one write per Frame, not per Tick");
    assertEquals(values.length, 20);
    assertEquals(values[0], ui.localization.formatNumber(3));
    assertEquals(values[19], ui.localization.formatNumber(60));
    assertEquals(bound.changes, 20);
    assertEquals(uiRuntimeInternal(ui).boundWrites("gears"), 40, "writer + the extra watcher");
    assertEquals(unchanged.writes, 1, "the immediate first render only");
    assertEquals(still.changes, 0);
    assertEquals(ui.flushes, 20);
  } finally {
    game.stop();
  }
});

Deno.test("one flush per Frame under advance too, and during a Tick Hold (UI keeps animating)", async () => {
  const { game, ui } = createTestUi({ plugins: [counterPlugin] });
  try {
    await game.start();
    const before = ui.flushes;
    advanceFrames(game, 5);
    assertEquals(ui.flushes - before, 5);
    const release = game.time.hold("flushTest");
    const ticks = game.time.tick;
    advanceFrames(game, 4);
    assertEquals(game.time.tick, ticks, "held: no Tick");
    assertEquals(ui.flushes - before, 9, "but every Frame flushed");
    release();
  } finally {
    game.stop();
  }
});

Deno.test("every selector is evaluated before the first watcher runs (evaluate pass, then write pass)", () => {
  const { game, ui } = createTestUi({ plugins: [counterPlugin] });
  try {
    const counter = game.world.resource("flushTestCounter");
    const order: string[] = [];
    const first = ui.bind((world) => {
      order.push("evaluate first");
      return world.resource("flushTestCounter").value;
    });
    const second = ui.bind((world) => {
      order.push("evaluate second");
      return world.resource("flushTestCounter").value;
    });
    first.watch(() => order.push("write first"));
    second.watch(() => order.push("write second"));
    order.length = 0;
    counter.value = 1;
    uiRuntimeInternal(ui).flushFrame();
    assertEquals(order, ["evaluate first", "evaluate second", "write first", "write second"]);
  } finally {
    game.stop();
  }
});

Deno.test("headless without a document: the flush runs and selectors evaluate; writers target nothing", async () => {
  const { game, ui } = createTestUi({ plugins: [counterPlugin], document: null });
  try {
    await game.start();
    const bound = ui.bind((world) => world.resource("flushTestCounter").value);
    game.step(2);
    game.step(2);
    assertEquals([bound.value, bound.changes, ui.flushes], [4, 2, 2]);
  } finally {
    game.stop();
  }
});
