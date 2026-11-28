/**
 * Tick-integrated phases (M03 contract §6.3, §7.5): constant rates give the closed form
 * `rate · tickTime`; a rate that changes mid-session (a style transition) moves the phase
 * continuously instead of jumping by `tickTime · Δrate`; Frames interpolate between the last two
 * Ticks; a Tick counter that goes back restarts.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { styleChannel } from "@toyart/style";
import { FAMILY_PARAM_INDEX, familyChannelOffsets } from "../materials/family_params.ts";
import { styleVectorOf } from "../post/style_vector_fixture.ts";
import { CLOUD_PHASE_SLOT, pulsePhaseSlot, TickPhases } from "./tick_phases.ts";

const DT = 1 / 60;
const SPEED = styleChannel("sky.clouds.speed");
const CLAY_PERIOD = familyChannelOffsets("clay")[FAMILY_PARAM_INDEX.emissivePulsePeriodS];

function vectorWith(speed: number, period: number): Float64Array {
  const vector = styleVectorOf("diorama");
  vector[SPEED] = speed;
  vector[CLAY_PERIOD] = period;
  return vector;
}

Deno.test("tick phases: constant rates equal the closed form rate · tickTime", () => {
  const phases = new TickPhases();
  const vector = vectorWith(0.5, 2);
  for (let tick = 100; tick <= 400; tick++) phases.advance(vector, tick, DT);
  phases.writeFrame(1);
  assertAlmostEquals(phases.frame[CLOUD_PHASE_SLOT], 0.5 * 400 * DT, 1e-9);
  const cycles = 400 * DT / 2;
  assertAlmostEquals(phases.frame[pulsePhaseSlot("clay")], cycles - Math.floor(cycles), 1e-9);
  phases.writeFrame(0.5); // Frame time (tick − 1 + alpha) · dt
  assertAlmostEquals(phases.frame[CLOUD_PHASE_SLOT], 0.5 * 399.5 * DT, 1e-9);
});

Deno.test("tick phases: a speed change mid-session moves the clouds continuously", () => {
  const phases = new TickPhases();
  let tick = 36_000; // 600 s of Tick time
  phases.advance(vectorWith(0.5, 2), tick, DT);
  phases.writeFrame(1);
  let last = phases.frame[CLOUD_PHASE_SLOT];
  // A 2 s transition from 0.5 to 0.3: every Tick moves at most max(speed) · dt.
  for (let step = 1; step <= 120; step++) {
    tick++;
    phases.advance(vectorWith(0.5 + (0.3 - 0.5) * (step / 120), 2), tick, DT);
    phases.writeFrame(1);
    const offset = phases.frame[CLOUD_PHASE_SLOT];
    assert(offset - last > 0 && offset - last <= 0.5 * DT + 1e-9, `step ${step}`);
    last = offset;
  }
  // The closed form would have jumped by tickTime · Δspeed = 600 · 0.2 = 120 noise units.
  assert(last - 0.5 * 600 < 1.01, `${last}`);
});

Deno.test("tick phases: a repeated Tick is ignored; a Tick counter that went back restarts", () => {
  const phases = new TickPhases();
  const vector = vectorWith(1, 1);
  phases.advance(vector, 10, DT);
  phases.advance(vector, 10, DT);
  phases.writeFrame(1);
  assertAlmostEquals(phases.frame[CLOUD_PHASE_SLOT], 10 * DT, 1e-12);
  phases.advance(vector, 2, DT);
  phases.writeFrame(1);
  assertAlmostEquals(phases.frame[CLOUD_PHASE_SLOT], 2 * DT, 1e-12);
  assertEquals(pulsePhaseSlot("clay") !== CLOUD_PHASE_SLOT, true);
});
