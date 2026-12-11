/**
 * The Level warm-up (M21 contract §9.1): renderer cache answers first, then shadow mode and
 * environment, compile and the hidden Frames inside the guard exemption with frustum culling off,
 * then the pipeline count, the warm-up mark and the budget check; a Quality switch during the
 * compile skips the hidden Frames; the exemption closes even when a step throws. Since M23 (§8.2,
 * §8.3) no Impostor is baked inside it, it times the compile, the hidden Frames and the present,
 * and on WebGPU the hidden Frames first build their pipelines in parallel and wait for them.
 *
 * @module
 */

import { assertEquals, assertRejects } from "@std/assert";
import { WARM_UP_FRAMES } from "../../pipeline_warm_up.ts";
import {
  disableFrustumCulling,
  type LevelWarmUpHost,
  runLevelWarmUp,
  type TraversableObject,
} from "./warm_up.ts";

interface RecordingOptions {
  /** What `current()` answers (default true). */
  current?: () => boolean;
  compileFails?: boolean;
  /** False: a WebGL2 renderer (no parallel pipeline pass). Default true. */
  asyncPipelines?: boolean;
}

function recordingHost(options: RecordingOptions = {}) {
  const steps: string[] = [];
  let exempt = 0;
  /**
   * A fake clock: the compile takes 100 ms, the parallel pass renders 15 and waits 30 for its
   * pipelines, the hidden Frames take 20, the present 3, the GPU 7.
   */
  let clock = 0;
  const host: LevelWarmUpHost = {
    beginExemption: () => {
      exempt++;
      steps.push("begin");
    },
    endExemption: () => {
      exempt--;
      steps.push("end");
    },
    visualsIdle: async () => {
      await Promise.resolve();
      steps.push(`visualsIdle exempt=${exempt}`);
    },
    prepareLevel: () => steps.push(`prepareLevel exempt=${exempt}`),
    compile: async () => {
      await Promise.resolve();
      clock += 100;
      steps.push(`compile exempt=${exempt}`);
      if (options.compileFails === true) throw new Error("compile failed");
    },
    current: () => options.current?.() ?? true,
    disableFrustumCulling: () => {
      steps.push("cullingOff");
      return () => steps.push("cullingOn");
    },
    buildsPipelinesAsync: () => options.asyncPipelines ?? true,
    prebuildHiddenFrames: (frames) => {
      clock += 15;
      steps.push(`prebuild ${frames} exempt=${exempt}`);
      return Promise.resolve().then(() => {
        clock += 30;
        steps.push(`prebuilt exempt=${exempt}`);
      });
    },
    renderHiddenFrames: (frames) => {
      clock += 20;
      steps.push(`frames ${frames} exempt=${exempt}`);
    },
    presentFrame: () => {
      clock += 3;
      steps.push(`present exempt=${exempt}`);
    },
    gpuIdle: async () => {
      await Promise.resolve();
      clock += 7;
      steps.push(`gpuIdle exempt=${exempt}`);
    },
    pipelines: () => {
      steps.push(`pipelines exempt=${exempt}`);
      return 42;
    },
    markWarmedUp: () => steps.push("markWarmedUp"),
    checkBudget: (pipelines) => steps.push(`checkBudget ${pipelines}`),
    now: () => clock,
  };
  return { host, steps };
}

Deno.test("runLevelWarmUp: the §9.1 order, no Impostor bake, steps 3–5 inside the exemption", async () => {
  const { host, steps } = recordingHost();
  assertEquals(await runLevelWarmUp(host), {
    pipelines: 42,
    compileMs: 100,
    hiddenFramesMs: 65, // the parallel pass (15 + 30) and the hidden Frames (20)
    presentMs: 10,
  });
  assertEquals(steps, [
    "visualsIdle exempt=0",
    "begin",
    "prepareLevel exempt=1",
    "compile exempt=1",
    // M23 §8.3: the parallel pipeline pass with culling off, its wait with culling back on
    "cullingOff",
    `prebuild ${WARM_UP_FRAMES} exempt=1`,
    "cullingOn",
    "prebuilt exempt=1",
    "cullingOff",
    `frames ${WARM_UP_FRAMES} exempt=1`,
    "cullingOn",
    "present exempt=1",
    "end",
    "gpuIdle exempt=0",
    "pipelines exempt=0",
    "markWarmedUp",
    "checkBudget 42",
  ]);
  assertEquals(WARM_UP_FRAMES, 3);
});

Deno.test("runLevelWarmUp: without asynchronous pipelines (WebGL2) no parallel pass runs", async () => {
  const { host, steps } = recordingHost({ asyncPipelines: false });
  const result = await runLevelWarmUp(host);
  assertEquals(result.hiddenFramesMs, 20);
  assertEquals(steps.some((step) => step.startsWith("prebuil")), false);
  assertEquals(steps.slice(3, 7), [
    "compile exempt=1",
    "cullingOff",
    `frames ${WARM_UP_FRAMES} exempt=1`,
    "cullingOn",
  ]);
});

Deno.test("runLevelWarmUp: a pipeline replaced while the parallel pass compiles skips step 5", async () => {
  let prebuilt = false;
  const { host, steps } = recordingHost({ current: () => !prebuilt });
  const prebuild = host.prebuildHiddenFrames;
  host.prebuildHiddenFrames = (frames) => prebuild(frames).then(() => void (prebuilt = true));
  const result = await runLevelWarmUp(host);
  assertEquals(result.hiddenFramesMs, 0);
  assertEquals(steps.includes("prebuilt exempt=1"), true);
  assertEquals(steps.some((step) => step.startsWith("frames")), false);
  assertEquals(steps.some((step) => step.startsWith("present")), false);
  assertEquals(steps.at(-3), "pipelines exempt=0");
});

Deno.test("runLevelWarmUp: a pipeline replaced during the compile skips the hidden Frames", async () => {
  const { host, steps } = recordingHost({ current: () => false });
  const result = await runLevelWarmUp(host);
  assertEquals([result.compileMs, result.hiddenFramesMs, result.presentMs], [100, 0, 7]);
  assertEquals(steps.some((step) => step.startsWith("prebuil")), false);
  assertEquals(steps.some((step) => step.startsWith("frames")), false);
  assertEquals(steps.some((step) => step.startsWith("present")), false);
  assertEquals(steps.includes("markWarmedUp"), true);
});

Deno.test("runLevelWarmUp: a failed compile closes the exemption and rejects", async () => {
  const { host, steps } = recordingHost({ compileFails: true });
  await assertRejects(() => runLevelWarmUp(host), Error, "compile failed");
  assertEquals(steps.at(-1), "end");
});

Deno.test("disableFrustumCulling: turns culling off below the root and restores it", () => {
  const make = (frustumCulled: boolean | undefined, children: TraversableObject[] = []) => {
    const object: TraversableObject & { children: TraversableObject[] } = {
      frustumCulled,
      children,
      traverse(callback) {
        callback(object);
        for (const child of children) child.traverse(callback);
      },
    };
    return object;
  };
  const culled = make(true);
  const alwaysDrawn = make(false);
  const group = make(undefined, [culled, alwaysDrawn]);
  const root = make(true, [group]);
  const restore = disableFrustumCulling(root);
  assertEquals([root.frustumCulled, culled.frustumCulled, alwaysDrawn.frustumCulled], [
    false,
    false,
    false,
  ]);
  restore();
  assertEquals([root.frustumCulled, culled.frustumCulled, alwaysDrawn.frustumCulled], [
    true,
    true,
    false,
  ]);
  assertEquals(group.frustumCulled, undefined);
});
