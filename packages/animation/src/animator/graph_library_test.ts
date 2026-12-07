/**
 * Resource "animationGraphs" (M04 §13.2, §18.2): compiled once per Asset ID and handle version,
 * recompiled after a hot reload of the graph or a change of its mesh (animators restart), failures
 * with their cause (TAE5009 logged once), and the handles released at teardown.
 *
 * @module
 */

import { assert, assertEquals, assertStrictEquals } from "@std/assert";
import { captureLogs, createSimulation } from "@toyart/core";
import { animationPlugin } from "../animation_plugin.ts";
import { animatorSimulation, WINDUP_MESH_META, windupGraph } from "./animator_test_support.ts";
import { graphLibraryOf } from "./graph_library.ts";

Deno.test("get compiles once and returns the same graph until the Asset changes", () => {
  const { sim, assets } = animatorSimulation();
  const library = sim.world.resource("animationGraphs");
  assertEquals(library.status("anim.windup-toy"), "unrequested");
  const graph = library.get("anim.windup-toy");
  assert(graph !== undefined);
  assertEquals(library.status("anim.windup-toy"), "ready");
  assertStrictEquals(library.get("anim.windup-toy"), graph);
  assertEquals(graph.clipNames, ["idle", "walk", "run", "jump-air", "fall", "land"]);
  assertEquals(assets.handles.get("anim.windup-toy")?.status, "ready", "one counted handle");
});

Deno.test("hot reload: a new graph version recompiles and restarts the animators using it", () => {
  const { sim, assets } = animatorSimulation();
  const toy = sim.world.spawn({
    animator: { graph: "anim.windup-toy" },
    animatorTestMover: { velocity: { x: 3, y: 0, z: 0 }, grounded: false },
  });
  sim.step(10);
  const pose = () => sim.world.get(toy.id)!.animatorPose!;
  assertEquals(pose().layers[0].state, "air");
  const before = sim.world.resource("animationGraphs").get("anim.windup-toy");
  const doc = windupGraph("animatorTestMover");
  assets.replaceDocument({
    ...doc,
    layers: [{ ...doc.layers[0], transitions: [] }],
    blink: undefined,
  });
  const after = sim.world.resource("animationGraphs").get("anim.windup-toy");
  assert(after !== undefined && after !== before, "recompiled");
  assertEquals(after.morphNames, []);
  sim.step(1);
  assertEquals(pose().layers[0].state, "locomotion", "restarted at the entry state");
  assertEquals(pose().layers[0].stateTicks, 1);
  assertEquals(Object.keys(pose().morphs), [], "re-bound to the new graph's morphs");
  sim.step(10);
  assertEquals(pose().layers[0].state, "locomotion", "the new graph has no transitions");
});

Deno.test("a changed mesh recompiles its graphs (clip durations come from its meta)", () => {
  const { sim, assets } = animatorSimulation();
  const library = graphLibraryOf(sim.world);
  assertEquals(library.compiled("anim.windup-toy")?.clipDurations[1], 1);
  assets.replaceMesh("mesh.char-windup-toy", {
    ...WINDUP_MESH_META,
    clips: { ...WINDUP_MESH_META.clips, walk: { durationS: 1.2 } },
  });
  assertEquals(library.compiled("anim.windup-toy")?.clipDurations[1], 1.2);
});

Deno.test("failures carry their cause; a compile error is TAE5009, logged once", () => {
  const doc = windupGraph("animatorTestMover");
  const { sim } = animatorSimulation({
    graphs: [{
      ...doc,
      layers: [{ ...doc.layers[0], states: { ...doc.layers[0].states, air: { clip: "hop" } } }],
    }],
  });
  const library = graphLibraryOf(sim.world);
  const logs = captureLogs();
  try {
    assertEquals(library.get("anim.windup-toy"), undefined);
    assertEquals(library.get("anim.windup-toy"), undefined);
    assertEquals(library.status("anim.windup-toy"), "failed");
    assertEquals(library.error("anim.windup-toy")?.code, "TAE5009");
    assert(library.failureCause("anim.windup-toy").includes("does not compile"));
    assertEquals(logs.records.filter((record) => record.code === "TAE5009").length, 1);
  } finally {
    logs.dispose();
  }
  assertEquals(library.get("anim.nothing"), undefined);
  assertEquals(library.status("anim.nothing"), "failed");
});

Deno.test("an empty graph id (a freshly added animator) requests and logs nothing", () => {
  const { sim, assets } = animatorSimulation();
  const logs = captureLogs();
  try {
    const library = sim.world.resource("animationGraphs");
    assertEquals(library.get(""), undefined);
    assertEquals(library.status(""), "unrequested");
    assertEquals(assets.handles.has(""), false);
    assertEquals(logs.records.map((record) => record.code), []);
  } finally {
    logs.dispose();
  }
});

Deno.test("without an Asset registry every graph fails with that cause", () => {
  const sim = createSimulation({ plugins: [animationPlugin] });
  const library = graphLibraryOf(sim.world);
  assertEquals(library.get("anim.windup-toy"), undefined);
  assert(library.failureCause("anim.windup-toy").includes("no Asset registry"));
});

Deno.test("teardown releases the graph handles", () => {
  const { sim, assets } = animatorSimulation();
  sim.world.resource("animationGraphs").get("anim.windup-toy");
  sim.dispose();
  assertEquals(assets.handles.get("anim.windup-toy")?.status, "released");
});
