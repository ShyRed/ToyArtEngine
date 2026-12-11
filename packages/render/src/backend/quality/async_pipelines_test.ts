/**
 * The parallel pipeline window of the Level warm-up (M23 contract §8.3): inside it three's
 * render-time pipeline update asks for asynchronous pipelines and the window resolves when they
 * are compiled; outside it (and on WebGL2) the renderer is untouched.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import {
  type AsyncPipelineOwner,
  type AsyncPipelines,
  buildsPipelinesAsync,
  createPipelinesAsync,
} from "./async_pipelines.ts";

/** A three 0.187 `Pipelines` double: `updateForRender` on the prototype, as in three. */
class FakePipelines implements AsyncPipelines {
  readonly calls: string[] = [];
  /** Resolvers of the asynchronous pipelines asked for, in order. */
  readonly compiling: (() => void)[] = [];

  updateForRender(renderObject: unknown): void {
    this.calls.push(`sync ${renderObject}`);
  }

  getForRender(renderObject: unknown, promises: Promise<unknown>[] | null): unknown {
    this.calls.push(`${promises === null ? "sync" : "async"} ${renderObject}`);
    promises?.push(new Promise<void>((resolve) => this.compiling.push(resolve)));
    return null;
  }
}

function fakeRenderer(webgpu: boolean): AsyncPipelineOwner & { _pipelines: FakePipelines } {
  return {
    backend: webgpu ? { isWebGPUBackend: true } : {},
    _pipelines: new FakePipelines(),
  };
}

Deno.test("createPipelinesAsync: renders inside the window ask for asynchronous pipelines", async () => {
  const renderer = fakeRenderer(true);
  const pipelines = renderer._pipelines;
  let settled = false;
  const done = createPipelinesAsync(renderer, () => {
    pipelines.updateForRender("a");
    pipelines.updateForRender("b");
  }).then((count) => {
    settled = true;
    return count;
  });
  assertEquals(pipelines.calls, ["async a", "async b"]);
  // The render-time update is three's own again as soon as the renders are done.
  assertEquals(Object.hasOwn(pipelines, "updateForRender"), false);
  pipelines.updateForRender("c");
  assertEquals(pipelines.calls.at(-1), "sync c");
  pipelines.compiling[0]();
  await Promise.resolve();
  assertEquals(settled, false, "waits for every pipeline");
  pipelines.compiling[1]();
  assertEquals(await done, 2);
});

Deno.test("createPipelinesAsync: restores the render-time update when a render throws", () => {
  const renderer = fakeRenderer(true);
  assertThrows(
    () =>
      createPipelinesAsync(renderer, () => {
        throw new Error("render failed");
      }),
    Error,
    "render failed",
  );
  assertEquals(Object.hasOwn(renderer._pipelines, "updateForRender"), false);
});

Deno.test("createPipelinesAsync: WebGL2 renders as is and resolves at once", async () => {
  const renderer = fakeRenderer(false);
  assertEquals(buildsPipelinesAsync(renderer), false);
  const count = await createPipelinesAsync(renderer, () => {
    renderer._pipelines.updateForRender("a");
  });
  assertEquals(count, 0);
  assertEquals(renderer._pipelines.calls, ["sync a"]);
});

Deno.test("buildsPipelinesAsync: WebGPU with three's pipeline cache only", () => {
  assert(buildsPipelinesAsync(fakeRenderer(true)));
  assertEquals(buildsPipelinesAsync({ backend: { isWebGPUBackend: true } }), false);
  assertEquals(
    buildsPipelinesAsync({ backend: { isWebGPUBackend: true }, _pipelines: null }),
    false,
  );
});
