/**
 * Benches for control routing (report only, `deno task bench`; M05 contract §19.5): `input.poll`
 * routing with 3 contexts on the stack and about 40 Bindings (budget 0.02 ms per Frame), and the
 * routing recompile of a push plus its release with a 5-deep stack (budget 0.05 ms).
 *
 * @module
 */

import type { InputOptions } from "../default_bindings.ts";
import { InputRuntime } from "../input_runtime.ts";
import { resolveInputOptions } from "../resolve_input_options.ts";
import { FakeClock } from "../testing/fakes.ts";

const OPTIONS = {
  actions: {
    accept: ["KeyF", "Gamepad.South"],
    wave: ["KeyQ", "Gamepad.North"],
    hop: ["KeyG", "Gamepad.R2"],
    crouch: ["KeyC", "ControlLeft"],
  },
  contexts: {
    prompt: { actions: ["accept"], below: "pass" },
    emote: { actions: ["wave"], below: "pass" },
  },
} as unknown as InputOptions;

const world: { phase: "input" | null } = { phase: null };
const input = new InputRuntime(world, resolveInputOptions(OPTIONS), new FakeClock());
input.contexts.push("emote");
input.contexts.push("prompt");
input.setButton("KeyW", true);
input.setButton("KeyF", true);

let flip = false;
Deno.bench("input.poll routing (3 contexts, ~40 Bindings, 4 key changes)", () => {
  flip = !flip;
  input.setButton("KeyD", flip);
  input.setButton("Space", flip);
  input.setButton("KeyQ", !flip);
  input.setButton("KeyG", !flip);
  world.phase = "input";
  input.pollFrame();
  world.phase = null;
});

const deep = new InputRuntime({ phase: null }, resolveInputOptions(OPTIONS), new FakeClock());
deep.contexts.push("emote");
deep.contexts.push("prompt");
deep.contexts.push("emote");
deep.contexts.push("prompt");
Deno.bench("routing recompile: push + release on a 5-deep stack", () => {
  const release = deep.contexts.push("menu");
  release();
});
