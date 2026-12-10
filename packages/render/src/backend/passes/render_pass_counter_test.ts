import { assertEquals, assertStrictEquals } from "@std/assert";
import type { RenderPassReport } from "../../render_passes.ts";
import {
  enterRenderKind,
  installRenderPassCounter,
  leaveRenderKind,
} from "./render_pass_counter.ts";
import { fakeMesh, FakeRenderer, fakeScene } from "./render_pass_counter_kit.ts";
import type { Object3D } from "../three_types.ts";
import { markRenderKind, tagRenderPass } from "./render_pass_tags.ts";

/** Sums of draw calls and triangles over every pass and shadow map (I3). */
function sums(report: RenderPassReport): { drawCalls: number; triangles: number } {
  let drawCalls = 0;
  let triangles = 0;
  for (const pass of Object.values(report.passes)) {
    drawCalls += pass.drawCalls;
    triangles += pass.triangles;
  }
  for (const shadow of report.shadowMaps) {
    drawCalls += shadow.drawCalls;
    triangles += shadow.triangles;
  }
  return { drawCalls, triangles };
}

/** A Frame like the backend's: a main scene with two nested shadow maps, a post quad, debug. */
function frameScenes() {
  const shared = {};
  const hull = fakeMesh({});
  tagRenderPass(hull as unknown as Object3D, "outline");
  const grass = fakeMesh({});
  tagRenderPass(grass as unknown as Object3D, "grass");
  const toy = fakeMesh(shared);
  const ground = fakeMesh(shared);
  const line = { material: {}, userData: {} }; // a line: no triangles
  const main = fakeScene("toyart:scene", (renderer) => {
    for (const cascade of [0, 1]) {
      const name = main.name;
      main.name = `Shadow Map [ ID: ${cascade} ]`; // as ShadowNode.renderShadow does
      renderer.render(main, null);
      main.name = name;
    }
    renderer.drawObject(toy, 300);
    renderer.drawObject(ground, 6, 4);
    renderer.drawObject(hull, 300);
    renderer.drawObject(grass, 12, 1000);
    renderer.drawObject(line, 10);
  });
  // Shadow renders run the same scene's callback, so it draws the casters when renamed.
  markRenderKind(main as unknown as Object3D, "scene");
  const casters = (renderer: FakeRenderer) => {
    renderer.drawObject(toy, 300);
    renderer.drawObject(hull, 300);
  };
  const originalDraw = main.draw;
  main.draw = (renderer) => {
    if (main.name.startsWith("Shadow Map")) casters(renderer);
    else originalDraw(renderer);
  };
  const quad = {
    ...fakeScene("", (renderer) => renderer.drawObject(quad, 3)),
    isMesh: true,
    isQuadMesh: true,
  };
  const debug = fakeScene("toyart:debugScene", (renderer) => renderer.drawObject(line, 20));
  markRenderKind(debug as unknown as Object3D, "debug");
  return { main, quad, debug };
}

Deno.test("per-pass draws and triangles sum to the Info totals, shadow maps nested in the scene render (I3)", () => {
  const renderer = new FakeRenderer();
  const counter = installRenderPassCounter(renderer);
  const { main, quad, debug } = frameScenes();
  for (let frame = 0; frame < 3; frame++) {
    renderer.info.reset();
    renderer.render(main, null);
    renderer.render(quad, null);
    renderer.render(debug, null);
    counter.publish();
    const report = counter.report;
    assertEquals(sums(report), {
      drawCalls: renderer.info.render.drawCalls,
      triangles: renderer.info.render.triangles,
    });
    assertEquals(report.passes.scene, { drawCalls: 3, triangles: 108, materials: 2 });
    assertEquals(report.passes.outline, { drawCalls: 1, triangles: 100, materials: 1 });
    assertEquals(report.passes.grass, { drawCalls: 1, triangles: 4000, materials: 1 });
    assertEquals(report.passes.post, { drawCalls: 1, triangles: 1, materials: 0 });
    assertEquals(report.passes.debug, { drawCalls: 1, triangles: 0, materials: 1 });
    assertEquals(report.passes.other.drawCalls, 0);
    assertEquals(report.shadowMaps.length, 2);
    for (const shadow of report.shadowMaps) {
      assertEquals(shadow.drawCalls, 2);
      assertEquals(shadow.triangles, 200);
      assertEquals(shadow.materials, 2);
      assertEquals(shadow.tagged, { outline: 1, impostor: 0, grass: 0, decal: 0 });
    }
  }
});

Deno.test("the report window is info.reset() to publish(), and publish() writes in place", () => {
  const renderer = new FakeRenderer();
  const counter = installRenderPassCounter(renderer);
  assertStrictEquals(installRenderPassCounter(renderer), counter, "once per renderer");
  const { main, debug } = frameScenes();
  const report = counter.report;
  const scene = report.passes.scene;
  renderer.info.reset();
  renderer.render(main, null);
  renderer.render(debug, null); // a capture or a held Frame between two windows
  renderer.info.reset();
  renderer.render(debug, null);
  counter.publish();
  assertStrictEquals(counter.report, report);
  assertStrictEquals(report.passes.scene, scene);
  assertEquals(report.passes.scene.drawCalls, 0);
  assertEquals(report.passes.debug.drawCalls, 1);
  assertEquals(report.shadowMaps.length, 0);
  assertEquals(sums(report).drawCalls, renderer.info.render.drawCalls);
});

Deno.test("render kinds: marks, QuadMesh as post, nested unmarked renders inherit, enter/leave scopes", () => {
  const renderer = new FakeRenderer();
  const counter = installRenderPassCounter(renderer);
  const mesh = fakeMesh();
  const unmarked = fakeScene("box", (r) => r.drawObject(mesh, 3));
  const bake = fakeScene("bake", (r) => r.render(unmarked, null));
  markRenderKind(bake as unknown as Object3D, "bake");
  const env = fakeScene("toyart:environmentSky", (r) => r.drawObject(mesh, 3));
  markRenderKind(env as unknown as Object3D, "environment");
  renderer.info.reset();
  renderer.render(unmarked, null); // top level, not a quad: other
  renderer.render(bake, null); // nested unmarked: bake
  renderer.render(env, null);
  enterRenderKind(renderer, "environment"); // e.g. the PMREM filter's box mesh
  renderer.render(unmarked, null);
  leaveRenderKind(renderer);
  renderer.render(unmarked, null); // back to other
  counter.publish();
  const passes = counter.report.passes;
  assertEquals(passes.other.drawCalls, 2);
  assertEquals(passes.bake.drawCalls, 1);
  assertEquals(passes.environment.drawCalls, 2);
  assertEquals(sums(counter.report).drawCalls, renderer.info.render.drawCalls);
});

Deno.test("a render that throws leaves the pass stack balanced", () => {
  const renderer = new FakeRenderer();
  const counter = installRenderPassCounter(renderer);
  const mesh = fakeMesh();
  const failing = fakeScene("fails", () => {
    throw new Error("boom");
  });
  markRenderKind(failing as unknown as Object3D, "bake");
  renderer.info.reset();
  try {
    renderer.render(failing, null);
  } catch {
    // expected
  }
  renderer.render(fakeScene("plain", (r) => r.drawObject(mesh, 3)), null);
  counter.publish();
  assertEquals(counter.report.passes.other.drawCalls, 1);
  assertEquals(counter.report.passes.bake.drawCalls, 0);
});

Deno.test("dispose restores the renderer's own members", () => {
  const renderer = new FakeRenderer();
  const update = renderer.info.update;
  const render = renderer.render;
  const draw = renderer.backend.draw;
  installRenderPassCounter(renderer).dispose();
  assertStrictEquals(renderer.info.update, update);
  assertStrictEquals(renderer.render, render);
  assertStrictEquals(renderer.backend.draw, draw);
});
