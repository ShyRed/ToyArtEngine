import {
  assert,
  assertAlmostEquals,
  assertEquals,
  assertNotEquals,
  assertThrows,
} from "@std/assert";
import { BOT_RADIUS_M, BOT_SPEED_MPS, BotPath, botSeed } from "./bot_paths.ts";

const SPAWN = { x: 32, y: 12, z: 32 };

function walk(path: BotPath, seconds: number, stepS = 0.05) {
  const positions = [];
  for (let t = 0; t < seconds; t += stepS) positions.push(path.advance(stepS));
  return positions;
}

Deno.test("the same seed walks the same path; another seed another", () => {
  const a = walk(new BotPath({ seed: 7, spawn: SPAWN }), 30);
  const b = walk(new BotPath({ seed: 7, spawn: SPAWN }), 30);
  const c = walk(new BotPath({ seed: 8, spawn: SPAWN }), 30);
  assertEquals(a, b);
  assertNotEquals(a.at(-1), c.at(-1));
});

Deno.test("a walk keeps 3 m/s, the spawn's height and stays within 64 m for ten minutes", () => {
  for (let bot = 0; bot < 16; bot++) {
    const path = new BotPath({ seed: botSeed(7, bot), spawn: SPAWN });
    let previous = path.position;
    for (let step = 0; step < 600 * 20; step++) {
      const next = path.advance(0.05);
      assertEquals(next.y, SPAWN.y);
      assert(Math.hypot(next.x - SPAWN.x, next.z - SPAWN.z) <= BOT_RADIUS_M + 1e-9);
      const moved = Math.hypot(next.x - previous.x, next.z - previous.z);
      assert(moved <= BOT_SPEED_MPS * 0.05 + 1e-9, `moved ${moved} m in one 50 ms step`);
      previous = next;
    }
  }
});

Deno.test("a walk turns every 2 to 6 seconds", () => {
  const path = new BotPath({ seed: 3, spawn: SPAWN });
  const turnsAt: number[] = [];
  let heading = path.heading;
  for (let step = 1; step <= 60 * 20; step++) {
    path.advance(0.05);
    if (path.heading !== heading) {
      turnsAt.push(step * 0.05);
      heading = path.heading;
    }
  }
  assert(turnsAt.length >= 10 && turnsAt.length <= 31, `${turnsAt.length} turns in a minute`);
  for (let i = 1; i < turnsAt.length; i++) {
    const leg = turnsAt[i] - turnsAt[i - 1];
    assert(leg >= 2 - 0.051 && leg <= 6 + 0.051, `a leg of ${leg} s`);
  }
});

Deno.test("velocity points along the heading at the walking speed", () => {
  const path = new BotPath({ seed: 11, spawn: SPAWN });
  const velocity = path.velocity;
  assertAlmostEquals(Math.hypot(velocity.x, velocity.z), BOT_SPEED_MPS, 1e-9);
  assertAlmostEquals(
    Math.atan2(velocity.z, velocity.x),
    Math.atan2(Math.sin(path.heading), Math.cos(path.heading)),
    1e-9,
  );
});

Deno.test("a reset moves the walk and keeps it inside the radius", () => {
  const path = new BotPath({ seed: 1, spawn: SPAWN });
  path.reset({ x: 40, y: 99, z: 30 });
  assertEquals(path.position, { x: 40, y: 12, z: 30 });
  path.reset({ x: SPAWN.x + 1000, y: 0, z: SPAWN.z });
  assertAlmostEquals(path.position.x, SPAWN.x + BOT_RADIUS_M, 1e-9);
});

Deno.test("bot seeds are distinct per bot and stable per run", () => {
  const seeds = new Set(Array.from({ length: 64 }, (_, index) => botSeed(7, index)));
  assertEquals(seeds.size, 64);
  assertEquals(botSeed(7, 3), botSeed(7, 3));
  assertNotEquals(botSeed(7, 3), botSeed(8, 3));
});

Deno.test("invalid options throw", () => {
  assertThrows(() => new BotPath({ seed: 1, spawn: SPAWN, minTurnS: 0 }), RangeError);
  assertThrows(() => new BotPath({ seed: 1, spawn: SPAWN, minTurnS: 5, maxTurnS: 4 }), RangeError);
  assertThrows(() => new BotPath({ seed: 1, spawn: SPAWN, radiusM: 0 }), RangeError);
});
