/**
 * PERF-05 benches (report only, `deno task bench`): `input.axis` and `pressed` (§14.3), read in a
 * Tick phase as gameplay Systems do, plus one Frame of `input.poll` + `input.latch`.
 *
 * @module
 */

import { InputRuntime } from "./input_state.ts";
import { resolveInputOptions } from "./resolve_input_options.ts";

const world = { phase: "tick" as const };
const input = new InputRuntime(world, resolveInputOptions({}));
input.setButton("KeyW", true);
input.setButton("KeyD", true);
input.setButton("Space", true);
input.pollFrame();
input.latchTick();

let sink = 0;

Deno.bench("input.axis (2D, Tick view)", () => {
  const move = input.axis("move");
  sink += move.x + move.y;
});

Deno.bench("input.axis (1D, Tick view)", () => {
  sink += input.axis("zoom");
});

Deno.bench("input.pressed (Tick view)", () => {
  if (input.pressed("jump")) sink += 1;
});

Deno.bench("input.poll + input.latch (default Bindings)", () => {
  input.pollFrame();
  input.latchTick();
});
