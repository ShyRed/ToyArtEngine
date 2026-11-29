/**
 * PERF-05 allocation gate for Binding Contexts (`deno task test:alloc`, M05 contract §19.6, I14):
 * with `menu` and a `pass` context pushed, `glyphControl` and the routing of 20 keys through
 * `setButton`, `input.poll` and `input.latch` allocate nothing. `contexts.push` itself is exempt (it
 * returns a fresh release function by design). Runs only with
 * `--v8-flags=--expose-gc,--min-semi-space-size=64`; ignored under plain `deno test`.
 *
 * @module
 */

import { assert } from "@std/assert";
import { assertNoAllocation, canMeasureAllocation } from "@toyart/core/testing";
import type { InputOptions } from "../default_bindings.ts";
import { createTestInput } from "../testing/fakes.ts";

/** Long enough for V8 to finish tiering up the measured functions (see input_alloc_test.ts). */
const WARMUP = 100_000;

const KEYS = [
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "Space",
  "Enter",
  "Escape",
  "Backspace",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "KeyE",
  "KeyF",
  "KeyQ",
  "ShiftLeft",
  "ShiftRight",
  "Minus",
  "Equal",
  "KeyG",
] as const;

Deno.test({
  name:
    "contexts: routing 20 keys through setButton, poll and latch with menu and a pass context pushed does not allocate",
  ignore: !canMeasureAllocation,
  async fn() {
    const t = createTestInput({
      actions: { accept: ["KeyF", "Gamepad.South"], wave: ["KeyQ"], hop: ["KeyG"] },
      contexts: { prompt: { actions: ["accept"], below: "pass" } },
    } as unknown as InputOptions);
    const { input, world, clock } = t;
    input.contexts.push("prompt");
    input.contexts.push("menu");
    const sink = { count: 0 };
    const state = { down: false };
    await assertNoAllocation({
      label: "setButton + poll + latch + glyphControl",
      warmUp: WARMUP,
      iteration: () => {
        state.down = !state.down;
        for (let i = 0; i < KEYS.length; i++) input.setButton(KEYS[i], state.down);
        world.phase = "input";
        input.pollFrame();
        world.phase = "preTick";
        input.latchTick();
        clock.tick += 1;
        world.phase = null;
        if (input.bindings.glyphControl("jump", "keyboardMouse") !== null) sink.count += 1;
        if (input.bindings.glyphControl("menuConfirm", "gamepad") !== null) sink.count += 1;
      },
    });
    assert(sink.count > 0);
  },
});
