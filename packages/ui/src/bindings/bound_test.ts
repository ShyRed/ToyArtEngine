/**
 * Bound Values and UI cells (UI-02, M05 contract §3.1–§3.3): evaluation at bind time without
 * watchers, watchers only on change (Object.is or a given equality), `immediate`, unsubscribe,
 * dispose (also inside a flush), bind inside a flush, the query form, TAE9401 once per Bound with
 * the last value kept, and cells that write nothing until the next flush.
 *
 * @module
 */

import { assert, assertEquals, assertFalse } from "@std/assert";
import { defineComponent, definePlugin, defineResource, field } from "@toyart/core";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { captureCodes, createTestUi } from "../testing/ui_test_kit.ts";
import { shallowEqual } from "./bound.ts";

declare module "@toyart/engine" {
  interface ResourceTypes {
    boundTestState: { value: number; list: number[] };
  }
  interface ComponentTypes {
    boundTestTag: { weight: number };
  }
}

const BoundTestTag = defineComponent("boundTestTag", {
  doc: "Test tag.",
  fields: { weight: field.number({ default: 1 }) },
});

const statePlugin = definePlugin({
  name: "boundTestState",
  components: [BoundTestTag],
  resources: [
    defineResource("boundTestState", {
      doc: "Test state.",
      create: () => ({ value: 0, list: [1, 2] }),
    }),
  ],
});

function setup() {
  const test = createTestUi({ plugins: [statePlugin] });
  const state = test.game.world.resource("boundTestState");
  const flush = () => uiRuntimeInternal(test.ui).flushFrame();
  return { ...test, state, flush };
}

Deno.test("shallowEqual compares arrays element-wise and plain objects by own keys", () => {
  assert(shallowEqual([1, "a"], [1, "a"]));
  assertFalse(shallowEqual([1, 2], [1, 2, 3]));
  assert(shallowEqual({ a: 1, b: NaN }, { b: NaN, a: 1 }));
  assertFalse(shallowEqual({ a: 1 }, { a: 1, b: undefined }));
  assertFalse(shallowEqual({ a: {} }, { a: {} }));
  assertFalse(shallowEqual(new Date(0), new Date(0)), "not plain objects");
  assert(shallowEqual(NaN, NaN));
});

Deno.test("bind evaluates once without calling watchers; watchers run only in a flush with a change", () => {
  const { game, ui, state, flush } = setup();
  try {
    state.value = 3;
    const bound = ui.bind((world) => world.resource("boundTestState").value, { label: "v" });
    assertEquals([bound.value, bound.label, bound.changes, bound.writes], [3, "v", 0, 0]);
    const calls: [number, number][] = [];
    bound.watch((value, previous) => calls.push([value, previous]));
    flush();
    assertEquals(calls, [], "no change, no call");
    state.value = 4;
    state.value = 5; // only the value at flush time counts
    flush();
    flush();
    assertEquals(calls, [[5, 3]]);
    assertEquals([bound.changes, bound.writes], [1, 1]);
  } finally {
    game.stop();
  }
});

Deno.test("immediate runs once in the next flush; writes count watcher calls; unsubscribe stops one", () => {
  const { game, ui, state, flush } = setup();
  try {
    const bound = ui.bind((world) => world.resource("boundTestState").value);
    const first: number[] = [];
    const second: number[] = [];
    const stop = bound.watch((value) => first.push(value), { immediate: true });
    bound.watch((value) => second.push(value));
    flush();
    assertEquals([first, second], [[0], []]);
    state.value = 1;
    flush();
    assertEquals([first, second, bound.writes], [[0, 1], [1], 3]);
    stop();
    state.value = 2;
    flush();
    assertEquals([first, second], [[0, 1], [1, 2]]);
  } finally {
    game.stop();
  }
});

Deno.test("equals: shallowEqual keeps a rebuilt array from counting as a change", () => {
  const { game, ui, state, flush } = setup();
  try {
    const plain = ui.bind((world) => [...world.resource("boundTestState").list]);
    const shallow = ui.bind((world) => [...world.resource("boundTestState").list], {
      equals: shallowEqual,
    });
    flush();
    assertEquals([plain.changes, shallow.changes], [1, 0]);
    state.list.push(3);
    flush();
    assertEquals([plain.changes, shallow.changes], [2, 1]);
  } finally {
    game.stop();
  }
});

Deno.test("dispose is idempotent and stops evaluation and watchers", () => {
  const { game, ui, state, flush } = setup();
  try {
    let evaluations = 0;
    const bound = ui.bind((world) => {
      evaluations++;
      return world.resource("boundTestState").value;
    });
    const calls: number[] = [];
    bound.watch((value) => calls.push(value));
    bound.dispose();
    bound.dispose();
    assert(bound.disposed);
    state.value = 1;
    const evaluated = evaluations;
    flush();
    assertEquals([evaluations, calls], [evaluated, []]);
  } finally {
    game.stop();
  }
});

Deno.test("dispose inside a flush takes effect at once: the disposed Bound's pending watchers do not run", () => {
  const { game, ui, state, flush } = setup();
  try {
    const killer = ui.bind((world) => world.resource("boundTestState").value);
    const victim = ui.bind((world) => world.resource("boundTestState").value);
    const after = ui.bind((world) => world.resource("boundTestState").value);
    const calls: string[] = [];
    killer.watch(() => {
      calls.push("killer");
      victim.dispose();
    });
    victim.watch(() => calls.push("victim"));
    after.watch(() => calls.push("after"));
    state.value = 1;
    flush();
    assertEquals(calls, ["killer", "after"], "the neighbour after the victim still runs");
    state.value = 2;
    flush();
    assertEquals(calls, ["killer", "after", "killer", "after"]);
  } finally {
    game.stop();
  }
});

Deno.test("a Bound created by a watcher is first evaluated (and watched) in the next flush", () => {
  const { game, ui, state, flush } = setup();
  try {
    const trigger = ui.bind((world) => world.resource("boundTestState").value);
    const created: number[] = [];
    trigger.watch(() => {
      const inner = ui.bind((world) => world.resource("boundTestState").value * 10);
      inner.watch((value) => created.push(value), { immediate: true });
    });
    state.value = 1;
    flush();
    assertEquals(created, []);
    flush();
    assertEquals(created, [10]);
  } finally {
    game.stop();
  }
});

Deno.test("the query form passes the live Query, cached by spec", () => {
  const { game, ui, flush } = setup();
  try {
    const spec = { with: ["boundTestTag" as const] };
    const count = ui.bind(spec, (entities) => entities.size);
    const again = ui.bind(spec, (entities) => entities.size);
    assertEquals([count.value, again.value], [0, 0]);
    game.world.spawn({ boundTestTag: {} });
    game.world.spawn({ boundTestTag: { weight: 2 } });
    flush();
    assertEquals([count.value, again.value], [2, 2]);
  } finally {
    game.stop();
  }
});

Deno.test("a throwing selector logs TAE9401 once, keeps the last value and the flush goes on", () => {
  const { game, ui, state, flush } = setup();
  try {
    const logs = captureCodes(() => {
      const failing = ui.bind((world) => {
        const value = world.resource("boundTestState").value;
        if (value > 0) throw new Error("boom");
        return value;
      }, { label: "failing" });
      const after = ui.bind((world) => world.resource("boundTestState").value);
      state.value = 1;
      flush();
      flush();
      assertEquals([failing.value, after.value], [0, 1]);
    });
    const warnings = logs.filter((entry) => entry.code === "TAE9401");
    assertEquals(warnings.length, 1);
    assert(warnings[0].message.includes('"failing"'));
  } finally {
    game.stop();
  }
});

Deno.test("a selector that spawns outside a phase logs TAE9401 'changed the World' once", () => {
  const { game, ui, flush } = setup();
  try {
    const logs = captureCodes(() => {
      ui.bind((world) => world.spawn({ boundTestTag: {} }).id, { label: "spawner" });
      flush();
      flush();
    });
    const warnings = logs.filter((entry) => entry.code === "TAE9401");
    assertEquals(warnings.length, 1);
    assert(warnings[0].message.includes("changed the World"));
  } finally {
    game.stop();
  }
});

Deno.test("cells: set writes no DOM, version counts changes, the next flush picks the value up", () => {
  const { game, ui, flush, document } = setup();
  try {
    const cell = ui.cell("a", { label: "tab" });
    const text = document!.createTextNode("");
    ui.text(text, () => cell.value);
    flush();
    assertEquals([text.data, text.writes, cell.version, cell.label], ["a", 1, 0, "tab"]);
    cell.set("b");
    cell.value = "b";
    assertEquals([text.data, cell.version], ["a", 1], "no DOM write and no version bump on equal");
    cell.update((value) => value + "!");
    flush();
    assertEquals([text.data, text.writes, cell.version], ["b!", 2, 2]);
    assertEquals(ui.cell(0).label, "cell#2");
  } finally {
    game.stop();
  }
});

Deno.test("a watcher that unsubscribes itself in the write pass does not make the next one miss the flush", () => {
  const { game, ui, state, flush } = setup();
  try {
    const bound = ui.bind((world) => world.resource("boundTestState").value);
    const calls: string[] = [];
    const stopA = bound.watch((value) => {
      calls.push(`A${value}`);
      stopA();
    });
    bound.watch((value) => calls.push(`B${value}`));
    state.value = 1;
    flush();
    state.value = 2;
    flush();
    assertEquals(calls, ["A1", "B1", "B2"]);
  } finally {
    game.stop();
  }
});
