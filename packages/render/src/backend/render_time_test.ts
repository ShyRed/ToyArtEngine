/**
 * The render clock (M21 contract §16, QA-21): it follows the interpolated Tick time, a frozen
 * clock holds its time whatever the Ticks do, and the tick phases written at a frozen time are
 * the closed form, independent of how many Ticks ran before.
 *
 * @module
 */

import { assertAlmostEquals, assertEquals } from "@std/assert";
import { styleChannel } from "@toyart/style";
import { FAMILY_PARAM_INDEX, familyChannelOffsets } from "../materials/family_params.ts";
import { styleVectorOf } from "../post/style_vector_fixture.ts";
import { RenderClock } from "./render_time.ts";
import { CLOUD_PHASE_SLOT, pulsePhaseSlot, TickPhases } from "./tick_phases.ts";

Deno.test("render clock: follows the Tick time, holds while frozen, follows again after", () => {
  const clock = new RenderClock();
  assertEquals([clock.nowS, clock.frozen], [0, false]);
  assertEquals(clock.advance(1.5), 1.5);
  clock.freeze(12.5);
  assertEquals([clock.nowS, clock.frozen], [12.5, true]);
  assertEquals(clock.advance(3), 12.5);
  assertEquals(clock.advance(99), 12.5);
  clock.unfreeze();
  assertEquals(clock.frozen, false);
  assertEquals(clock.advance(4), 4);
});

Deno.test("render clock: a negative or non-finite freeze time pins 0", () => {
  const clock = new RenderClock();
  for (const bad of [-1, NaN, Infinity]) {
    clock.freeze(bad);
    assertEquals(clock.advance(5), 0);
  }
});

Deno.test("tick phases at a frozen time do not depend on the Ticks that ran before", () => {
  const vector = styleVectorOf("diorama");
  vector[styleChannel("sky.clouds.speed")] = 0.5;
  vector[familyChannelOffsets("clay")[FAMILY_PARAM_INDEX.emissivePulsePeriodS]] = 2;
  const a = new TickPhases();
  const b = new TickPhases();
  for (let tick = 1; tick <= 50; tick++) a.advance(vector, tick, 1 / 60);
  for (let tick = 1; tick <= 900; tick++) b.advance(vector, tick, 1 / 60);
  a.writeAt(vector, 12.5);
  b.writeAt(vector, 12.5);
  assertEquals([...a.frame], [...b.frame]);
  assertAlmostEquals(a.frame[CLOUD_PHASE_SLOT], 6.25, 1e-9);
  assertAlmostEquals(a.frame[pulsePhaseSlot("clay")], 0.25, 1e-9);
});
