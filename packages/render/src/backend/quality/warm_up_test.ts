/**
 * The Level warm-up (M21 contract §9.1): renderer cache answers first, then shadow mode and
 * environment, compile and the hidden Frames inside the guard exemption with frustum culling off,
 * then the pipeline count, the warm-up mark and the budget check; a Quality switch during the
 * compile skips the hidden Frames; the exemption closes even when a step throws. Since M23 (§8.2,
 * §8.3) no Impostor is baked inside it, and it times the compile, the hidden Frames and the present.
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

function recordingHost(options: { current?: boolean; compileFails?: boolean } = {}) {
  const steps: string[] = [];
  let exempt = 0;
  /** A fake clock: the compile takes 100 ms, the hidden Frames 20, the present 3, the GPU 7. */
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
    current: () => options.current ?? true,
    disableFrustumCulling: () => {
      steps.push("cullingOff");
      return () => steps.push("cullingOn");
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
    hiddenFramesMs: 20,
    presentMs: 10,
  });
  assertEquals(steps, [
    "visualsIdle exempt=0",
    "begin",
    "prepareLevel exempt=1",
    "compile exempt=1",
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

Deno.test("runLevelWarmUp: a pipeline replaced during the compile skips the hidden Frames", async () => {
  const { host, steps } = recordingHost({ current: false });
  const result = await runLevelWarmUp(host);
  assertEquals([result.compileMs, result.hiddenFramesMs, result.presentMs], [100, 0, 7]);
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
