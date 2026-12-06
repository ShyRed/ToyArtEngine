/**
 * Test support of the examples' headless tests: {@link startExample} runs an example the way the
 * page does (the examples Project, the example's Level and Plugins, then its `setup`) in a Test
 * World (`createTestWorld`, `@toyart/engine/testing`), and {@link stepUntil} steps until a
 * condition holds, letting promises settle between Ticks.
 *
 * @module
 */

import { type Entity, setLogLevel } from "@toyart/engine";
import { createTestWorld, type TestWorld, type TestWorldOptions } from "@toyart/engine/testing";
import { examplesProject } from "../toyart.project.ts";
import type { ExampleDefinition } from "./define_example.ts";

/** A started Test World running `example` (its `setup` has run). */
export async function startExample(
  example: ExampleDefinition,
  options: Omit<TestWorldOptions, "project" | "level" | "plugins"> = {},
): Promise<TestWorld> {
  setLogLevel("audio", "error"); // TAE9801: headless Games play no sound
  const test = await createTestWorld({
    ...options,
    project: examplesProject,
    level: example.level,
    plugins: example.plugins,
  });
  try {
    await example.setup?.(test.game);
  } catch (error) {
    await test.dispose();
    throw error;
  }
  return test;
}

/**
 * Steps one Tick at a time until `done()` holds or `maxTicks` passed, letting asset loads and other
 * async work finish between Ticks (a timer turn each Tick); returns whether it held.
 */
export async function stepUntil(
  test: TestWorld,
  done: () => boolean,
  maxTicks = 600,
): Promise<boolean> {
  for (let tick = 0; tick < maxTicks; tick++) {
    if (done()) return true;
    test.step(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return done();
}

/** {@link stepUntil} without waiting between Ticks: fast, for long simulations with no async work. */
export function simulateUntil(test: TestWorld, done: () => boolean, maxTicks = 600): boolean {
  for (let tick = 0; tick < maxTicks && !done(); tick++) test.step(1);
  return done();
}

/** The live Entity named `name`; throws when there is none. */
export function named(test: TestWorld, name: string): Entity {
  const entity = test.world.findByName(name);
  if (entity === undefined) throw new Error(`No Entity named "${name}"`);
  return entity;
}
