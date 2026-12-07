/**
 * The Game Speed assist (A11Y-07; M18 contract §13.6): `time.assistScale` accepts 0.5..1 (TAE1116
 * outside), multiplies the time scale from the next Frame, and leaves `step()` and `time.scale`
 * alone.
 *
 * @module
 */

import { assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "../errors/toyart_error.ts";
import { createSimulation } from "./simulation.ts";

Deno.test("assistScale defaults to 1 and rejects values outside 0.5..1 with TAE1116", () => {
  const simulation = createSimulation();
  assertEquals(simulation.time.assistScale, 1);
  for (const value of [0.49, 1.01, Number.NaN, -1, "0.8" as unknown as number]) {
    const error = assertThrows(() => (simulation.time.assistScale = value));
    assertEquals(isToyArtError(error, "TAE1116"), true, String(value));
  }
  simulation.time.assistScale = 0.5;
  assertEquals(simulation.time.assistScale, 0.5);
  simulation.time.assistScale = 1;
  assertEquals(simulation.time.assistScale, 1);
});

Deno.test("the effective scale is scale × assistScale; step() and time.scale ignore it", () => {
  const simulation = createSimulation({ tickRate: 60 });
  simulation.time.assistScale = 0.5;
  // One second of real time at half speed runs 30 Ticks (within the catch-up cap of 5 per Frame).
  for (let frame = 0; frame < 60; frame++) simulation.advance(1 / 60);
  assertEquals(simulation.time.tick, 30);
  assertEquals(simulation.time.scale, 1);
  simulation.time.setScale(2);
  for (let frame = 0; frame < 60; frame++) simulation.advance(1 / 60);
  assertEquals(simulation.time.tick, 90, "2 × 0.5 = full speed");
  simulation.step(3);
  assertEquals(simulation.time.tick, 93, "step() runs exactly the Ticks it is given");
});
