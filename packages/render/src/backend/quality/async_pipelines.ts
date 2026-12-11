/**
 * Render pipelines built in parallel during the hidden warm-up Frames (PERF-03, M23 contract
 * §8.3). A render outside `compileAsync` creates each new pipeline with WebGPU's synchronous
 * `createRenderPipeline`, and the GPU process compiles those one after another on its main thread
 * before it presents again: after the hidden Frames that was 1.7–2.7 s of a cold load on the
 * reference machine. Inside {@link createPipelinesAsync} the renderer asks for every new render
 * pipeline with `createRenderPipelineAsync` instead, as `compileAsync` does, so the GPU process
 * compiles them on its worker threads at the same time; a draw whose pipeline is not ready yet is
 * skipped (three 0.187 `Pipelines.isReady`), which a hidden Frame can afford.
 *
 * Pinned to three 0.187: `Renderer._pipelines.updateForRender(renderObject)` is replaced on the
 * instance by `getForRender(renderObject, promises)` for the duration of the window. Only the
 * WebGPU backend: the WebGL2 backend never marks an asynchronously linked program ready, so its
 * draws would be skipped for good.
 *
 * @module
 */

/** The private renderer members read here (three 0.187 `Renderer._pipelines`). */
export interface AsyncPipelineOwner {
  readonly backend: { readonly isWebGPUBackend?: true };
  readonly _pipelines?: AsyncPipelines | null;
}

/** three 0.187 `Pipelines`: the render-time update and the compile-time variant. */
export interface AsyncPipelines {
  updateForRender(renderObject: unknown): void;
  getForRender(renderObject: unknown, promises: Promise<unknown>[] | null): unknown;
}

/** True when {@link createPipelinesAsync} can build pipelines asynchronously (WebGPU). */
export function buildsPipelinesAsync(renderer: AsyncPipelineOwner): boolean {
  const pipelines = renderer._pipelines;
  return renderer.backend.isWebGPUBackend === true && pipelines !== null &&
    pipelines !== undefined && typeof pipelines.getForRender === "function";
}

/**
 * Runs `work` (renders) with every new render pipeline created asynchronously and resolves with
 * their number when all of them are compiled (or failed: three logs a failed pipeline). Without
 * asynchronous building ({@link buildsPipelinesAsync} false) it runs `work` as is and resolves
 * with 0.
 */
export function createPipelinesAsync(
  renderer: AsyncPipelineOwner,
  work: () => void,
): Promise<number> {
  if (!buildsPipelinesAsync(renderer)) {
    work();
    return Promise.resolve(0);
  }
  const pipelines = renderer._pipelines!;
  const pending: Promise<unknown>[] = [];
  const own = Object.prototype.hasOwnProperty.call(pipelines, "updateForRender");
  const previous = pipelines.updateForRender;
  pipelines.updateForRender = (renderObject) => {
    pipelines.getForRender(renderObject, pending);
  };
  try {
    work();
  } finally {
    if (own) pipelines.updateForRender = previous;
    else delete (pipelines as Partial<AsyncPipelines>).updateForRender;
  }
  return Promise.allSettled(pending).then(() => pending.length);
}
