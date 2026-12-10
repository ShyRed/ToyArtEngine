/**
 * The bounded wait for the ui modules before Frame 1 (M22 §2.3): an idle queue resolves at once, a
 * module that arrives in time is waited for, and a never-settling import stops holding the first
 * Frame after the wait.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { setLogLevel } from "@toyart/core";
import { waitForUiModules } from "./ui_modules_wait.ts";

/** A queue whose one tracked import settles when `finish` runs (or never). */
function trackedImport() {
  let pending = 1;
  let settle!: () => void;
  const idle = new Promise<void>((resolve) => (settle = resolve));
  return {
    queue: { pending: () => pending, whenIdle: () => idle },
    finish() {
      pending = 0;
      settle();
    },
  };
}

Deno.test("an idle ui-modules queue does not hold the first Frame", async () => {
  const never = { pending: () => 0, whenIdle: () => new Promise<void>(() => {}) };
  assertEquals(await waitForUiModules(never), true);
});

Deno.test("a module that arrives within the wait is waited for", async () => {
  const tracked = trackedImport();
  const waiting = waitForUiModules(tracked.queue, 5);
  setTimeout(() => tracked.finish(), 10);
  assertEquals(await waiting, true);
});

Deno.test("a never-settling import stops holding the first Frame after the wait", async () => {
  setLogLevel("engine", "error"); // the expiry note is info
  const tracked = trackedImport(); // never finished
  const started = performance.now();
  assertEquals(await waitForUiModules(tracked.queue, 0.05), false);
  const waitedMs = performance.now() - started;
  assertEquals(waitedMs >= 40, true, `${waitedMs} ms`);
});
