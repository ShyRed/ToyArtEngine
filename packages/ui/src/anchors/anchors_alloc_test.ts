/**
 * PERF-05 allocation gate for anchors (M05 contract §19.6, I14): 10 anchors following moving
 * Entities through a fake projector allocate nothing per flush once their positions were seen (the
 * axis strings are cached per quantized value). Runs only under `deno task test:alloc`.
 *
 * @module
 */

import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { FakeProjector } from "../testing/fake_projector.ts";

Deno.test({
  name: "10 anchors on moving Entities do not allocate per flush",
  ignore: !canMeasureAllocation,
  async fn() {
    const { game, ui, document } = createTestUi();
    try {
      await game.start();
      const internal = uiRuntimeInternal(ui);
      internal.setProjector(new FakeProjector());
      const toys = Array.from({ length: 10 }, (_, i) => {
        const toy = game.world.spawn({ transform: { position: { x: i, y: 0, z: 0 } } });
        const label = document!.createElement("div");
        label.rect = { left: 0, top: 0, width: 24, height: 12 };
        ui.anchor(label, { entity: toy, clamp: true });
        return toy;
      });
      let frame = 0;
      await assertNoAllocation({
        label: "flush with 10 moving anchors",
        warmUp: 2_000,
        iteration: () => {
          // A bounded, repeating path: 400 distinct positions per toy.
          const t = (frame++ % 400) / 40;
          for (let i = 0; i < toys.length; i++) toys[i].transform!.position.x = i + t;
          internal.flushFrame();
        },
      });
    } finally {
      game.stop();
    }
  },
});
