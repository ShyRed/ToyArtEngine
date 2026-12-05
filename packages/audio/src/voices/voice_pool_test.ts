/**
 * The voice pool exit criterion (M14 contract §19.1): priority stealing, refusal, oldest among
 * equals, per-sound limits and capacity changes.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { MAX_VOICES } from "../audio_constants.ts";
import { type VoiceGrant, VoicePool } from "./voice_pool.ts";

/** Grants a request and occupies the slot; returns the (copied) grant. */
function play(
  pool: VoicePool,
  key: string,
  priority: number,
  now: number,
  maxPerKey = 8,
): VoiceGrant {
  const grant = pool.request({ key, priority, maxPerKey, now });
  const copy = { ...grant } as VoiceGrant;
  if (grant.kind !== "refused") pool.occupy(grant.slot, key, priority, now);
  return copy;
}

/** A pool of 32 voices with priorities 100..131 started at t = 0..31; returns slot per priority. */
function fullPool(): { pool: VoicePool; slotOf: Map<number, number> } {
  const pool = new VoicePool(MAX_VOICES);
  const slotOf = new Map<number, number>();
  for (let i = 0; i < 32; i++) {
    const grant = play(pool, `sound${i}`, 100 + i, i);
    assertEquals(grant.kind, "free");
    if (grant.kind === "free") slotOf.set(100 + i, grant.slot);
  }
  return { pool, slotOf };
}

Deno.test("the 33rd voice at priority 140 steals the priority-100 voice", () => {
  const { pool, slotOf } = fullPool();
  assertEquals(pool.active, 32);
  const grant = pool.request({ key: "loud", priority: 140, maxPerKey: 8, now: 40 });
  assertEquals(grant, { kind: "steal", slot: slotOf.get(100)!, reason: "priority" });
});

Deno.test("a request below every playing voice is refused", () => {
  const { pool } = fullPool();
  assertEquals(pool.request({ key: "quiet", priority: 99, maxPerKey: 8, now: 40 }), {
    kind: "refused",
  });
});

Deno.test("equal priorities steal the oldest voice", () => {
  const pool = new VoicePool(4);
  const slots: number[] = [];
  for (let i = 0; i < 4; i++) {
    const grant = play(pool, `same${i}`, 128, 10 - i); // the last one started first
    if (grant.kind === "free") slots.push(grant.slot);
  }
  const grant = pool.request({ key: "new", priority: 128, maxPerKey: 8, now: 20 });
  assertEquals(grant, { kind: "steal", slot: slots[3], reason: "priority" });
});

Deno.test("a 5th sfx.boing steals the oldest boing with maxPerKey 4", () => {
  const pool = new VoicePool(MAX_VOICES);
  const boings: number[] = [];
  for (let i = 0; i < 4; i++) {
    const grant = play(pool, "sfx.boing", 128, i, 4);
    if (grant.kind === "free") boings.push(grant.slot);
  }
  play(pool, "sfx.pop", 128, 5, 4);
  const grant = pool.request({ key: "sfx.boing", priority: 128, maxPerKey: 4, now: 6 });
  assertEquals(grant, { kind: "steal", slot: boings[0], reason: "perKey" });
});

Deno.test("capacity 16 stops the lowest-priority voices first", () => {
  const { pool, slotOf } = fullPool();
  const stopped = pool.setCapacity(16);
  assertEquals(stopped, Array.from({ length: 16 }, (_, i) => slotOf.get(100 + i)!));
  assertEquals(pool.active, 16);
  assertEquals(pool.capacity, 16);
  // Full at 16: a lower request is refused, a higher one steals priority 116.
  assertEquals(pool.request({ key: "x", priority: 50, maxPerKey: 8, now: 50 }).kind, "refused");
  assertEquals(pool.request({ key: "x", priority: 200, maxPerKey: 8, now: 50 }), {
    kind: "steal",
    slot: slotOf.get(116)!,
    reason: "priority",
  });
});

Deno.test("released slots are free again", () => {
  const pool = new VoicePool(2);
  const a = play(pool, "a", 1, 0);
  play(pool, "b", 1, 1);
  if (a.kind !== "free") throw new Error("expected free");
  pool.release(a.slot);
  assertEquals(pool.active, 1);
  assertEquals(pool.request({ key: "c", priority: 0, maxPerKey: 8, now: 2 }), {
    kind: "free",
    slot: a.slot,
  });
});
