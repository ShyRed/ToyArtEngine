/**
 * PERF-05 bench for anchors (M05 contract §19.5, report only, `deno task bench`): 50 anchors on a
 * moving camera (every projection changes every Frame), fake projector, fake DOM; budget ≤ 0.2 ms
 * per Frame.
 *
 * @module
 */

import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { FakeProjector } from "../testing/fake_projector.ts";

const { game, ui, document } = createTestUi();
const internal = uiRuntimeInternal(ui);
const projector = new FakeProjector();
internal.setProjector(projector);
for (let i = 0; i < 50; i++) {
  const toy = game.world.spawn({
    transform: { position: { x: (i % 10) * 2 - 10, y: 0, z: Math.floor(i / 10) } },
  });
  const label = document!.createElement("div");
  label.rect = { left: 0, top: 0, width: 40, height: 18 };
  ui.anchor(label, { entity: toy, clamp: { marginPx: 8 } });
}
let frame = 0;
const step = () => {
  projector.centerX = 400 + ((frame++ % 240) - 120) * 0.7; // the camera pans
  internal.flushFrame();
};
for (let i = 0; i < 200; i++) step();

Deno.bench("ui.flush: 50 anchors, moving camera (budget 0.2 ms)", () => step());
