/**
 * PERF-05 benches for `ui.flush` (M05 contract §19.5, report only, `deno task bench`):
 *
 * - the sandbox HUD (a counter changing every Frame and three hearts), one open Screen with six
 *   buttons, and 10 anchors on moving Entities, on the fake DOM (budget ≤ 0.3 ms per Frame);
 * - 1,000 unchanged primitive Bound Values (budget ≤ 10 µs per Frame).
 *
 * @module
 */

import { defineScreen } from "../screens/define_screen.ts";
import { hudCounter } from "../widgets/hud/hud_counter.ts";
import { hudHearts } from "../widgets/hud/hud_hearts.ts";
import { uiRuntimeInternal } from "../ui_runtime.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { FakeProjector } from "../testing/fake_projector.ts";

/** The sandbox-like scene of the first budget. */
function hudScene() {
  const { game, ui, document } = createTestUi();
  const internal = uiRuntimeInternal(ui);
  internal.setProjector(new FakeProjector());
  let gears = 0;
  ui.mount("top-left", hudCounter(ui, { key: "hud.gears", count: () => gears }).element);
  ui.mount("top-right", hudHearts(ui, { value: () => 3 - (gears % 4), max: () => 3 }).element);
  ui.screens.push(defineScreen({
    name: "benchPause",
    doc: "Six buttons.",
    mount(host) {
      for (let i = 0; i < 6; i++) {
        const button = document!.createElement("button");
        button.textContent = `Item ${i}`;
        host.element.append(button);
      }
    },
  }));
  const toys = Array.from({ length: 10 }, (_, i) => {
    const toy = game.world.spawn({ transform: { position: { x: i, y: 0, z: 0 } } });
    const label = document!.createElement("div");
    label.rect = { left: 0, top: 0, width: 32, height: 16 };
    ui.anchor(label, { entity: toy, clamp: true });
    return toy;
  });
  let frame = 0;
  return () => {
    gears++;
    const t = (frame++ % 400) / 40;
    for (let i = 0; i < toys.length; i++) toys[i].transform!.position.x = i + t;
    internal.flushFrame();
  };
}

/** 1,000 unchanged primitive Bound Values with a watcher each. */
function primitiveScene() {
  const { ui } = createTestUi();
  const cell = ui.cell(7);
  for (let i = 0; i < 1_000; i++) ui.bind(() => cell.value).watch(() => {});
  const internal = uiRuntimeInternal(ui);
  return () => internal.flushFrame();
}

const hud = hudScene();
const primitives = primitiveScene();
for (let i = 0; i < 200; i++) {
  hud();
  primitives();
}

Deno.bench(
  "ui.flush: sandbox HUD, one open Screen, 10 moving anchors (budget 0.3 ms)",
  () => hud(),
);
Deno.bench("ui.flush: 1,000 unchanged primitive Bound Values (budget 10 µs)", () => primitives());
