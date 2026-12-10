/**
 * `WorkFrames` (M24 §3.2 step 4, implementation note (A) under §3.4): the browser Frame source of
 * `game.work.settle()`, worked Frames, and a fallback only while the page is hidden.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createSimulation, workQueuesSeams } from "@toyart/core";
import { WorkFrames } from "./work_frames.ts";

/** The hidden-page fallback the tests use, ms. */
const WAIT_MS = 5;

/** Waits real milliseconds (well past {@link WAIT_MS}). */
const after = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A page whose visibility the test sets. */
function fakePage(hidden: boolean) {
  const page = { hidden };
  return { page, frames: new WorkFrames(() => page.hidden, WAIT_MS) };
}

Deno.test("worked() wakes every wait", async () => {
  const { frames } = fakePage(false);
  let woken = 0;
  const waits = [frames.next().then(() => woken++), frames.next().then(() => woken++)];
  frames.worked();
  await Promise.all(waits);
  assertEquals([woken, frames.waiting], [2, 0]);
});

Deno.test("a visible page waits for a worked Frame however long it takes", async () => {
  const { frames } = fakePage(false);
  let done = false;
  const wait = frames.next().then(() => done = true);
  await after(WAIT_MS * 6);
  assertEquals([done, frames.waiting], [false, 1], "no Frame worked: no quiet Frame");
  frames.worked();
  await wait;
  assertEquals(done, true);
});

Deno.test("a hidden page ends a wait after the fallback and forgets it", async () => {
  const { frames } = fakePage(true);
  await frames.next();
  assertEquals(frames.waiting, 0, "the timed-out wait left the list");
});

Deno.test("hiding the page arms pending waits; showing it again disarms them", async () => {
  const { page, frames } = fakePage(false);
  let done = false;
  const wait = frames.next().then(() => done = true);
  page.hidden = true;
  frames.visibilityChanged();
  page.hidden = false;
  frames.visibilityChanged();
  await after(WAIT_MS * 6);
  assertEquals(done, false, "visible again: waits for a worked Frame");
  page.hidden = true;
  frames.visibilityChanged();
  await wait;
  assertEquals([done, frames.waiting], [true, 0]);
});

Deno.test("settle() on a visible page counts only worked Frames", async () => {
  const { frames } = fakePage(false);
  const simulation = createSimulation();
  const work = simulation.world.resource("workQueues");
  workQueuesSeams(work).setNextFrame(frames.next);
  let settled = false;
  const settling = work.settle({ quietFrames: 2 }).then(() => settled = true);
  await after(WAIT_MS * 6);
  assertEquals(settled, false, "no Frame worked yet");
  frames.worked();
  await after(WAIT_MS * 6);
  assertEquals(settled, false, "one quiet Frame of two");
  frames.worked();
  await settling;
  assertEquals(settled, true);
  simulation.dispose();
});

Deno.test("every wait asks the loop for a Frame, so a still or idle loop advances settle", async () => {
  let requested = 0;
  const frames = new WorkFrames(() => false, WAIT_MS, () => requested++);
  const first = frames.next();
  const second = frames.next();
  assertEquals(requested, 2, "one request per wait");
  frames.worked();
  await Promise.all([first, second]);
  assertEquals(frames.waiting, 0);
});
