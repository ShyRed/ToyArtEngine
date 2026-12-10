/**
 * PERF-05 allocation gate for the per-pass draw counter (PERF-17, M24 contract I4): a warm Frame
 * of draws through the wrapped `render`, backend `draw` and `info.update`, nested shadow maps, the
 * window reset and `publish()` allocate nothing. Runs only under `deno task test:alloc`
 * (`--expose-gc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import type { Object3D } from "../three_types.ts";
import { installRenderPassCounter } from "./render_pass_counter.ts";
import {
  fakeMesh,
  FakeRenderer,
  type FakeRenderObject,
  fakeScene,
} from "./render_pass_counter_kit.ts";
import { markRenderKind, tagRenderPass } from "./render_pass_tags.ts";

Deno.test({
  name: "the per-pass draw counter does not allocate per Frame",
  ignore: !canMeasureAllocation,
  async fn() {
    const renderer = new FakeRenderer();
    const counter = installRenderPassCounter(renderer);
    const hull = fakeMesh();
    tagRenderPass(hull as unknown as Object3D, "outline");
    const draws: FakeRenderObject[] = [
      { object: fakeMesh(), material: {}, count: 300, instances: 1 },
      { object: fakeMesh(), material: {}, count: 6, instances: 40 },
      { object: hull, material: hull.material, count: 300, instances: 1 },
    ];
    const shadowNames = ["Shadow Map [ ID: 1 ]", "Shadow Map [ ID: 2 ]"];
    const drawAll = (r: FakeRenderer) => {
      // Index loops: the iterator of a for-of in a call V8 does not inline would be the test's
      // own allocation.
      for (let i = 0; i < draws.length; i++) r.backend.draw(draws[i], r.info);
    };
    const main = fakeScene("toyart:scene", (r) => {
      if (main.name !== "toyart:scene") {
        drawAll(r);
        return;
      }
      for (let i = 0; i < shadowNames.length; i++) {
        main.name = shadowNames[i];
        r.render(main, null);
        main.name = "toyart:scene";
      }
      drawAll(r);
    });
    markRenderKind(main as unknown as Object3D, "scene");
    const quadDraw: FakeRenderObject = { object: fakeMesh(), material: {}, count: 3, instances: 1 };
    const quad = { ...fakeScene("", (r) => r.backend.draw(quadDraw, r.info)), isQuadMesh: true };
    await assertNoAllocation({
      label: "pass counter: render, draw, info.update, reset and publish",
      warmUp: 2_000,
      iteration: () => {
        renderer.info.reset();
        renderer.render(main, null);
        renderer.render(quad, null);
        counter.publish();
      },
    });
  },
});
