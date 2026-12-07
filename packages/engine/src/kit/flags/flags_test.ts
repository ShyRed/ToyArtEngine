/**
 * The `flags` Resource (M16 contract §3.4): offline set and get, name and int32 rules (TAE9038),
 * `flagChanged` events, the online mirror of `FlagsChanged` (full and partial), TAE9037 online, and
 * the offline values restored after leaving the Room.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { FlagsChanged } from "@toyart/net";
import { createGame } from "../../create_game.ts";
import { createFlags, toInt32 } from "./flags_resource.ts";
import { createFlagsPlugin } from "./flags_plugin.ts";
import { installFakeOnlineGame } from "./fake_game_link.ts";

Deno.test("offline set and get per scope; missing is 0; 0 removes the entry", () => {
  const flags = createFlags();
  assertEquals(flags.get("metGardener"), 0);
  flags.set("metGardener", 1);
  flags.set("coins", 5, "player");
  assertEquals([flags.get("metGardener"), flags.get("coins", "player"), flags.get("coins")], [
    1,
    5,
    0,
  ]);
  assertEquals(flags.version, 2);
  flags.set("metGardener", 0);
  assertEquals([...flags.entries("world")], []);
  assertEquals([...flags.entries("player")], [["coins", 5]]);
});

Deno.test("values are int32 and names follow FLAG_NAME_PATTERN (TAE9038)", () => {
  const flags = createFlags();
  flags.set("big", 1e12);
  flags.set("fraction", -2.7);
  assertEquals([flags.get("big"), flags.get("fraction")], [2147483647, -2]);
  assertEquals(toInt32(Number.NaN), 0);
  for (const name of ["Bad", "a..b", "a-b", "x".repeat(65), ""]) {
    assert(isToyArtError(assertThrows(() => flags.set(name, 1)), "TAE9038"), name);
  }
});

Deno.test("onChange listeners see each real change once; unsubscribe stops them", () => {
  const flags = createFlags();
  const seen: string[] = [];
  const stop = flags.onChange((name, scope, value) => seen.push(`${scope}:${name}=${value}`));
  flags.set("a", 1);
  flags.set("a", 1);
  flags.set("b", 2, "player");
  stop();
  flags.set("a", 3);
  assertEquals(seen, ["world:a=1", "player:b=2"]);
});

Deno.test("the online mirror: full replaces a scope, partial changes names, set fails TAE9037", () => {
  const flags = createFlags();
  flags.set("offlineOnly", 7);
  flags.enterOnline();
  assertEquals(flags.get("offlineOnly"), 0);
  flags.applyServer("world", true, [{ name: "gate", value: 1 }, { name: "bell", value: 2 }]);
  flags.applyServer("world", false, [{ name: "bell", value: 3 }]);
  assertEquals([flags.get("gate"), flags.get("bell")], [1, 3]);
  flags.applyServer("world", true, [{ name: "bell", value: 4 }]);
  assertEquals([flags.get("gate"), flags.get("bell")], [0, 4]);
  assert(isToyArtError(assertThrows(() => flags.set("gate", 1)), "TAE9037"));
  flags.leaveOnline();
  assertEquals([flags.get("offlineOnly"), flags.get("bell")], [7, 0]);
  flags.set("offlineOnly", 8);
  assertEquals(flags.get("offlineOnly"), 8);
});

Deno.test("the Plugin emits flagChanged in the next Tick and mirrors the Room", () => {
  const game = createGame({ headless: true, plugins: [createFlagsPlugin()] });
  try {
    const fake = installFakeOnlineGame(game.world, game);
    const reader = game.events.reader("flagChanged");
    const flags = game.world.resource("flags");
    flags.set("metGardener", 1);
    assertEquals(reader.read().length, 0);
    game.step();
    assertEquals(reader.read().map((event) => ({ ...event })), [
      { name: "metGardener", scope: "world", value: 1 },
    ]);

    fake.setOnline(true);
    fake.emit(FlagsChanged, {
      scope: "player",
      full: true,
      flags: [{ name: "coins", value: 3 }],
    });
    assertEquals(flags.get("coins", "player"), 3);
    assertEquals(flags.get("metGardener"), 0);
    game.step();
    const names = reader.read().map((event) => `${event.scope}:${event.name}=${event.value}`);
    assertEquals(names, ["world:metGardener=0", "player:coins=3"]);
    assert(isToyArtError(assertThrows(() => flags.set("x", 1)), "TAE9037"));

    fake.setOnline(false);
    assertEquals([flags.get("metGardener"), flags.get("coins", "player")], [1, 0]);
  } finally {
    game.stop();
  }
});
