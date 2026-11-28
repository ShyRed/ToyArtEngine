/**
 * The render counters and the recompile guard against a stand-in renderer: a fake debug hook, a
 * node manager with a node-builder cache keyed like three's (material + variant), and a backend
 * whose create* calls are counted.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { captureLogs } from "@toyart/core";
import { type CountedRenderer, RenderCounters } from "./render_counters.ts";

interface FakeObject {
  readonly name: string;
  readonly userData: Record<string, unknown>;
}
interface FakeRenderObject {
  readonly object: FakeObject;
  readonly material: { readonly name: string };
  readonly context: { readonly id: number };
  /** Cache key of the variant (receiveShadow, attributes, MRT...). */
  readonly variant: string;
}

/** A renderer stand-in whose node manager builds once per (material, variant, context). */
function fakeRenderer() {
  const data = new WeakMap<object, { nodeBuilderState?: unknown }>();
  const cache = new Map<string, unknown>();
  const renderer: CountedRenderer & { programs: number } = {
    programs: 0,
    debug: { onNodeBuilderCreated: null },
    info: {
      memory: {
        get programs() {
          return renderer.programs;
        },
      },
    },
    backend: {
      createProgram: () => renderer.programs++,
      createRenderPipeline: () => undefined,
      createComputePipeline: () => undefined,
    },
    _nodes: {
      get(renderObject: unknown) {
        let entry = data.get(renderObject as object);
        if (entry === undefined) data.set(renderObject as object, entry = {});
        return entry;
      },
      getForRender(renderObject: unknown) {
        const ro = renderObject as FakeRenderObject;
        const entry = this.get(ro);
        if (entry.nodeBuilderState !== undefined) return entry.nodeBuilderState;
        const key = `${ro.material.name}|${ro.variant}|${ro.context.id}`;
        let state = cache.get(key);
        if (state === undefined) {
          renderer.debug.onNodeBuilderCreated?.({}, ro);
          renderer.backend.createProgram();
          renderer.backend.createRenderPipeline();
          cache.set(key, state = { key });
        }
        entry.nodeBuilderState = state;
        return state;
      },
    },
  };
  return renderer;
}

function draw(renderer: CountedRenderer, ro: FakeRenderObject): void {
  renderer._nodes.getForRender(ro);
}

const object = (id: number): FakeObject => ({ name: `entity:${id}`, userData: { entityId: id } });
const material = { name: "toy:vinyl|coral|character|0|1" };
const scene = { id: 1 };
const scenePass = { id: 2 };

Deno.test("RenderCounters: counts node builds, pipelines and programs", () => {
  const renderer = fakeRenderer();
  const counters = new RenderCounters(renderer);
  draw(renderer, { object: object(1), material, context: scene, variant: "a" });
  draw(renderer, { object: object(2), material, context: scene, variant: "a" }); // cache hit
  assertEquals([counters.nodeBuilds, counters.pipelinesCreated, counters.programsCreated], [
    1,
    1,
    1,
  ]);
  assertEquals(counters.programs, 1);
  renderer.backend.createComputePipeline();
  assertEquals(counters.pipelinesCreated, 2);
  counters.dispose();
  draw(renderer, { object: object(3), material, context: scene, variant: "b" });
  assertEquals(counters.nodeBuilds, 1, "disposed counters stop counting");
});

Deno.test("guard: one material built for several render objects and variants is not flagged", () => {
  const renderer = fakeRenderer();
  const logs = captureLogs();
  try {
    const counters = new RenderCounters(renderer);
    const shared = object(1);
    draw(renderer, { object: shared, material, context: scene, variant: "receiveShadow" });
    draw(renderer, { object: object(2), material, context: scene, variant: "noReceiveShadow" });
    draw(renderer, { object: object(3), material, context: scene, variant: "edgeBand" });
    draw(renderer, { object: shared, material, context: scenePass, variant: "receiveShadow+mrt" });
    assertEquals(counters.nodeBuilds, 4);
    assertEquals(counters.unexpectedRecompiles, 0);
    assertEquals(logs.records.filter((record) => record.code === "TAE2013").length, 0);
  } finally {
    logs.dispose();
  }
});

Deno.test("guard: an existing draw built a second time logs TAE2013 once per key and context", () => {
  const renderer = fakeRenderer();
  const logs = captureLogs();
  try {
    const counters = new RenderCounters(renderer, { transition: () => 7 });
    const target = object(5);
    draw(renderer, { object: target, material, context: scene, variant: "a" });
    // A cache-keyed property changed: three.js makes a new RenderObject for the same chain.
    draw(renderer, { object: target, material, context: scene, variant: "b" });
    draw(renderer, { object: target, material, context: scene, variant: "c" });
    assertEquals(counters.unexpectedRecompiles, 2);
    const warnings = logs.records.filter((record) => record.code === "TAE2013");
    assertEquals(warnings.length, 1);
    assertEquals(warnings[0].level, "warn");
    assertEquals(warnings[0].message.includes("Entity 5"), true);
    assertEquals(warnings[0].message.includes("transition 7"), true);
    assertEquals(warnings[0].message.includes(material.name), true);
    // A rebuild into an already built variant is no compile and no warning.
    draw(renderer, { object: target, material, context: scene, variant: "a" });
    assertEquals(counters.unexpectedRecompiles, 2);
  } finally {
    logs.dispose();
  }
});

Deno.test("guard: exempt during a Quality switch, prewarm and capture warm-up (nested)", () => {
  const renderer = fakeRenderer();
  const logs = captureLogs();
  try {
    const counters = new RenderCounters(renderer);
    const target = object(9);
    draw(renderer, { object: target, material, context: scene, variant: "a" });
    counters.beginQualitySwitch();
    counters.beginQualitySwitch(); // nested: a capture warm-up inside a prewarm
    draw(renderer, { object: target, material, context: scene, variant: "lite" });
    counters.endQualitySwitch();
    draw(renderer, { object: target, material, context: scene, variant: "full" });
    assertEquals(counters.exempt, true);
    counters.endQualitySwitch();
    assertEquals(counters.exempt, false);
    assertEquals(counters.unexpectedRecompiles, 0);
    assertEquals(counters.nodeBuilds, 3, "builds inside the window still count");
    draw(renderer, { object: target, material, context: scene, variant: "outside" });
    assertEquals(counters.unexpectedRecompiles, 1);
    assertEquals(logs.records.filter((record) => record.code === "TAE2013").length, 1);
  } finally {
    logs.dispose();
  }
});

Deno.test("guard: the same render object asked twice (async build) counts once", () => {
  const renderer = fakeRenderer();
  const counters = new RenderCounters(renderer);
  const ro = { object: object(1), material, context: scene, variant: "a" };
  draw(renderer, ro);
  renderer._nodes.get(ro).nodeBuilderState = undefined; // as if its async build had not landed
  draw(renderer, ro);
  assertEquals(counters.unexpectedRecompiles, 0);
});
