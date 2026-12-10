/**
 * M24 §6.4 (QA-25): the network checks that moved to headless tests stay out of the browser e2e
 * files: `rooms.e2e.ts` has no Timing Budget for the resume and no wall-clock waits in its step 1.
 *
 * @module
 */

import { assert } from "@std/assert";

/** The source of an e2e file next to this test. */
function source(name: string): string {
  return Deno.readTextFileSync(new URL(`./${name}`, import.meta.url));
}

Deno.test("rooms.e2e.ts: no Timing Budget for the resume, Tick waits in step 1", () => {
  const rooms = source("rooms.e2e.ts");
  assert(!rooms.includes("checkTimingBudget"), "no checkTimingBudget call in rooms.e2e.ts");
  assert(!/RESUME_BUDGET/.test(rooms), "no resume budget constant");
  assert(!rooms.includes("waitForTimeout(1_500)"), "the settle is a Tick wait");
  assert(!rooms.includes("waitForTimeout(2_000)"), "the walk is a Tick wait");
  assert(rooms.includes("waitTicks(a.page, SETTLE_TICKS)"));
  assert(rooms.includes("waitTicks(a.page, WALK_TICKS)"));
  assert(rooms.includes("dropConnection()"), "one real-socket resume stays");
});
