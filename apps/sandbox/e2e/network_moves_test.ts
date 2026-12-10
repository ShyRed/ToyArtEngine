/**
 * M24 §6.4 (QA-25): the network checks that moved to headless tests stay out of the browser e2e
 * files: `rooms.e2e.ts` has no Timing Budget for the resume and no wall-clock waits in its step 1,
 * `world_edits.e2e.ts` has no Timing Budget at all and no quota or request-limit step, and
 * `authority.e2e.ts` keeps one grant on the real socket instead of the race.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { ROOMS_MIN_WALK_M, ROOMS_SETTLE_TICKS, ROOMS_WALK_TICKS } from "./rooms_walk.ts";
import { TICKS_PER_SECOND } from "./simulation_waits.ts";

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
  assert(rooms.includes("waitTicks(b.page, SETTLE_TICKS)"), "B settles on its own Ticks too");
  assert(rooms.includes("waitTicks(a.page, WALK_TICKS)"));
  assert(rooms.includes("startX + ROOMS_MIN_WALK_M") && rooms.includes("> ROOMS_MIN_WALK_M"));
  // The page counts its 60 Hz simulation Ticks, not the server's 20 Hz (§6.4 note (CI)).
  assert(rooms.includes("const SETTLE_TICKS = ROOMS_SETTLE_TICKS;"), "settle from rooms_walk.ts");
  assert(rooms.includes("const WALK_TICKS = ROOMS_WALK_TICKS;"), "walk from rooms_walk.ts");
  const walk = source("rooms_walk.ts");
  assert(walk.includes("ROOMS_SETTLE_TICKS = 1.5 * TICKS_PER_SECOND;"), "settle 1.5 s");
  assert(walk.includes("ROOMS_WALK_TICKS = 1.75 * TICKS_PER_SECOND;"), "walk 1.75 s");
  assert(rooms.includes("dropConnection()"), "one real-socket resume stays");
});

Deno.test("rooms.e2e.ts step 1 settles 1.5 s and walks 1.75 s of 60 Hz Ticks, at least 5 m", () => {
  assertEquals(TICKS_PER_SECOND, 60);
  assertEquals(ROOMS_SETTLE_TICKS / TICKS_PER_SECOND, 1.5);
  assertEquals(ROOMS_WALK_TICKS / TICKS_PER_SECOND, 1.75);
  assertEquals(ROOMS_MIN_WALK_M, 5);
});

Deno.test("world_edits.e2e.ts: no Timing Budget; quota and request limits live in server tests", () => {
  const edits = source("world_edits.e2e.ts");
  assert(!edits.includes("checkTimingBudget"), "no checkTimingBudget call in world_edits.e2e.ts");
  assert(!edits.includes('"TAE8952"'), "the quota check moved to EditQuotaTests");
  assert(!edits.includes('"TAE8962"'), "the request limits moved to ChunkRequestLimitTests");
  assert(edits.includes("waitForEditSeq(b, outcome.result.seq)"), "B receives the op and editSeq");
});

Deno.test("authority.e2e.ts: one ownership grant on the real socket, no race", () => {
  const authority = source("authority.e2e.ts");
  assert(authority.includes('"A is granted the crate"'));
  assert(
    !authority.includes("Promise.all([roomOf<boolean>(a, request)"),
    "the race moved headless",
  );
});
