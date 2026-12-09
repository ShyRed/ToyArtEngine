import { assert, assertEquals } from "@std/assert";
import { styleFixture } from "../../materials/style_state_fixture.ts";
import { styleChannel } from "@toyart/style";
import { ENVIRONMENT_MIN_INTERVAL_S } from "../../environment.ts";
import {
  ENVIRONMENT_INPUT_FLOATS,
  environmentInputs,
  environmentInputsMoved,
  EnvironmentTrigger,
} from "./env_trigger.ts";

const SUN = { x: 0, y: 0.5, z: Math.sqrt(0.75) };

function inputsOf(vector: Float64Array, sun = SUN): Float64Array {
  return environmentInputs(vector, sun, new Float64Array(ENVIRONMENT_INPUT_FLOATS));
}

function dioramaVector(): Float64Array {
  return styleFixture("diorama").style.vector.slice();
}

Deno.test("the first check regenerates; unchanged inputs never do again", () => {
  const trigger = new EnvironmentTrigger();
  const inputs = inputsOf(dioramaVector());
  assert(trigger.pending);
  assertEquals(trigger.check(inputs, 0, false), true);
  for (const now of [0.1, 1, 10, 100]) assertEquals(trigger.check(inputs, now, false), false);
});

Deno.test("a colour moved more than ΔE 0.02 regenerates, at most every 0.5 s of render time", () => {
  const trigger = new EnvironmentTrigger();
  const vector = dioramaVector();
  trigger.check(inputsOf(vector), 10, false);
  const zenithL = styleChannel("sky.zenith");
  vector[zenithL] += 0.015;
  assertEquals(trigger.check(inputsOf(vector), 20, false), false, "below the threshold");
  vector[zenithL] += 0.01;
  assertEquals(trigger.check(inputsOf(vector), 10.2, false), false, "inside the interval");
  assertEquals(trigger.check(inputsOf(vector), 10 + ENVIRONMENT_MIN_INTERVAL_S, false), true);
  assertEquals(trigger.check(inputsOf(vector), 11, false), false, "the new reference holds");
});

Deno.test("a 2° turn of the sun or a skyAmount change counts like a colour", () => {
  const vector = dioramaVector();
  const base = inputsOf(vector);
  // A turn of the azimuth by θ moves the sun (elevation 30°) by about 0.866 θ.
  const yawed = (theta: number) => ({
    x: Math.sqrt(0.75) * Math.sin(theta),
    y: 0.5,
    z: Math.sqrt(0.75) * Math.cos(theta),
  });
  assert(environmentInputsMoved(base, inputsOf(vector, yawed(0.05))), "2.5° turn");
  assert(!environmentInputsMoved(base, inputsOf(vector, yawed(0.02))), "1° turn");
  vector[styleChannel("fog.skyAmount")] += 0.1;
  assert(environmentInputsMoved(base, inputsOf(vector)));
});

Deno.test("invalidate regenerates at once; a frozen clock regenerates on a style change", () => {
  const trigger = new EnvironmentTrigger();
  const vector = dioramaVector();
  trigger.check(inputsOf(vector), 5, true);
  assertEquals(trigger.check(inputsOf(vector), 5, true), false, "frozen and unchanged");
  trigger.invalidate();
  assertEquals(trigger.check(inputsOf(vector), 5, true), true);
  vector[styleChannel("fog.color")] += 0.05;
  assertEquals(trigger.check(inputsOf(vector), 5, true), true, "frozen: no interval to wait for");
});

Deno.test("a render clock that went back counts as elapsed", () => {
  const trigger = new EnvironmentTrigger();
  const vector = dioramaVector();
  trigger.check(inputsOf(vector), 30, false);
  vector[styleChannel("sky.horizon") + 1] += 0.05;
  assertEquals(trigger.check(inputsOf(vector), 2, false), true);
});
