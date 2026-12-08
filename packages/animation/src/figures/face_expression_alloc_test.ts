/**
 * PERF-05 allocation gate for `animation.faceExpression` (M21 §15.4): 600 Ticks with 20 Toy
 * Figures on `anim.toy-figure`, half of them talking, all blinking. No `face.*` events fire
 * (event emission is excluded like other event producers). Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64` (`deno task test:alloc`).
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { setAnimatorParam } from "../animator/animator_api.ts";
import { animatorSimulation } from "../animator/animator_test_support.ts";
import { registerBuiltInAnimation } from "../animator/graph_library.ts";
import { loadFaceExpressionSystem } from "./face_expression.ts";
import { TOY_FIGURE_GRAPH_ID } from "./toy_figure_graph.ts";
import { TOY_FIGURE_GRAPH, toyFigureMeshMeta } from "./toy_figure_graph_document.ts";
import { TOY_FIGURE_MESH_ID } from "./toy_figure_rig.ts";

Deno.test({
  name: "animation.faceExpression with 20 Toy Figures (blink, talk) does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    await loadFaceExpressionSystem();
    const { sim } = animatorSimulation({ graphs: [], style: "storybook" });
    registerBuiltInAnimation(sim.world, [TOY_FIGURE_GRAPH], {
      [TOY_FIGURE_MESH_ID]: toyFigureMeshMeta(),
    });
    for (let i = 0; i < 20; i++) {
      const figure = sim.world.spawn({
        animator: { graph: TOY_FIGURE_GRAPH_ID },
        toyFigureFace: { blinkSeed: i },
      });
      sim.step(1);
      setAnimatorParam(sim.world, figure.id, "talking", i % 2 === 0);
    }
    try {
      await assertNoAllocation({
        label: "step(1) with 20 Toy Figure faces",
        warmUp: 3_000,
        iterations: 600,
        iteration: () => sim.step(1),
      });
    } finally {
      sim.dispose();
    }
  },
});
