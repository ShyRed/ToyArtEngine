/**
 * The Console Command registry (DEV-13, M05 contract §15.1): registration (TAE9019), listing with
 * usage lines, line parsing (quotes, escapes, argument kinds incl. EntityId and Stable ID), and
 * errors as results (TAE9016 with did-you-mean, TAE9017 with the usage line, TAE9018, a thrown
 * ToyArtError keeps its code). `run` never throws.
 *
 * @module
 */

import { assert, assertEquals, assertThrows } from "@std/assert";
import { createGame } from "../../create_game.ts";
import { worldErrors } from "@toyart/world";
import { isToyArtError } from "@toyart/core";
import type { ConsoleCommand } from "./console_commands.ts";
import { tokenizeLine } from "./console_parse.ts";

/** A headless Game with an `echo` command that returns its parsed arguments as JSON. */
function gameWithEcho(args: ConsoleCommand["args"]) {
  const game = createGame({ headless: true });
  game.commands.register({
    name: "echo",
    doc: "Echoes the parsed arguments.",
    args,
    run: (parsed) => JSON.stringify(parsed),
  });
  return game;
}

Deno.test("tokenizeLine: whitespace, quotes with spaces, escaped quotes and backslashes", () => {
  assertEquals(tokenizeLine("  spawn   prefab.gear 0 1 0 "), {
    ok: true,
    tokens: ["spawn", "prefab.gear", "0", "1", "0"],
  });
  assertEquals(tokenizeLine('toast "Hello there" "say \\"hi\\"" "a\\\\b" ""'), {
    ok: true,
    tokens: ["toast", "Hello there", 'say "hi"', "a\\b", ""],
  });
  assertEquals(tokenizeLine('toast "open'), { ok: false, reason: "unterminated quote" });
});

Deno.test("register, list (sorted, with usage) and unregister; duplicates are TAE9019", () => {
  const game = gameWithEcho([
    { name: "text", kind: "string", doc: "Text." },
    { name: "count", kind: "number", doc: "How many.", optional: true },
  ]);
  try {
    const remove = game.commands.register({ name: "alpha", doc: "First.", run: () => {} });
    const names = game.commands.list().map((entry) => entry.name);
    assertEquals(names, [...names].sort());
    assertEquals(game.commands.list().find((entry) => entry.name === "echo"), {
      name: "echo",
      doc: "Echoes the parsed arguments.",
      usage: "echo <text> [count]",
    });
    const error = assertThrows(() =>
      game.commands.register({ name: "alpha", doc: "Again.", run: () => {} })
    );
    assert(isToyArtError(error) && error.code === "TAE9019");
    remove();
    remove();
    assertEquals(game.commands.list().some((entry) => entry.name === "alpha"), false);
  } finally {
    game.stop();
  }
});

Deno.test("argument kinds: number, boolean, assetId, entity (EntityId and Stable ID), string", async () => {
  const game = gameWithEcho([
    { name: "n", kind: "number", doc: "" },
    { name: "b", kind: "boolean", doc: "" },
    { name: "a", kind: "assetId", doc: "" },
    { name: "e", kind: "entity", doc: "" },
    { name: "s", kind: "string", doc: "", optional: true },
  ]);
  try {
    const crate = game.world.spawn({ uid: { value: "crate-1" } });
    const byId = await game.commands.run(`echo -1.5e2 on prefab.gear ${crate.id} "two words"`);
    assertEquals(byId, {
      ok: true,
      output: JSON.stringify({ n: -150, b: true, a: "prefab.gear", e: crate.id, s: "two words" }),
    });
    const byUid = await game.commands.run("echo 0 0 prefab.gear crate-1");
    assertEquals(JSON.parse(byUid.output), { n: 0, b: false, a: "prefab.gear", e: crate.id });
    for (
      const line of [
        "echo 1x on prefab.gear 1",
        "echo Infinity on prefab.gear 1",
        "echo 1 yes prefab.gear 1",
        "echo 1 on Prefab.Gear 1",
        "echo 1 on prefab.gear 99999",
        "echo 1 on prefab.gear nobody",
      ]
    ) {
      const result = await game.commands.run(line);
      assertEquals(result.ok, false, line);
      assertEquals(result.error?.code, "TAE9017", line);
      assert(result.output.includes("echo <n> <b> <a> <e> [s]"), result.output);
    }
  } finally {
    game.stop();
  }
});

Deno.test("wrong argument counts and unterminated quotes are TAE9017 with the usage line", async () => {
  const game = gameWithEcho([{ name: "text", kind: "string", doc: "" }]);
  try {
    for (const line of ["echo", "echo a b", 'echo "open']) {
      const result = await game.commands.run(line);
      assertEquals([result.ok, result.error?.code], [false, "TAE9017"], line);
      assert(result.output.includes("Usage: echo <text>"), result.output);
    }
  } finally {
    game.stop();
  }
});

Deno.test("an unknown command is TAE9016 with did-you-mean; an empty line is a no-op", async () => {
  const game = gameWithEcho([]);
  try {
    const result = await game.commands.run("ecoh");
    assertEquals([result.ok, result.error?.code], [false, "TAE9016"]);
    assert(result.output.includes('"echo"'), result.output);
    assertEquals(await game.commands.run("   "), { ok: true, output: "" });
  } finally {
    game.stop();
  }
});

Deno.test("a throwing command is TAE9018 (the Game keeps running); ToyArtErrors keep their code", async () => {
  const game = createGame({ headless: true });
  try {
    game.commands.register({
      name: "boom",
      doc: "Throws.",
      run(_args, context) {
        context.print("before");
        throw new Error("kaput");
      },
    });
    game.commands.register({
      name: "missing",
      doc: "Throws a world error.",
      run: () => {
        throw worldErrors.unknownPrefab({ prefab: "prefab.x", candidates: [] });
      },
    });
    const boom = await game.commands.run("boom");
    assertEquals([boom.ok, boom.error?.code], [false, "TAE9018"]);
    assert(boom.error!.message.includes("kaput"));
    assert(boom.output.startsWith("before\n"), boom.output);
    const missing = await game.commands.run("missing");
    assertEquals(missing.error?.code, "TAE7401");
    game.step(0);
    assertEquals(game.state, "created", "the Game still steps");
  } finally {
    game.stop();
  }
});

Deno.test("print lines and the returned string form the output; async commands are awaited", async () => {
  const game = createGame({ headless: true });
  try {
    game.commands.register({
      name: "slow",
      doc: "Waits, prints and returns.",
      async run(_args, context) {
        await Promise.resolve();
        context.print("one");
        assertEquals(context.game, game as never);
        assertEquals(context.world, game.world);
        return "two";
      },
    });
    assertEquals(await game.commands.run("slow"), { ok: true, output: "one\ntwo" });
  } finally {
    game.stop();
  }
});
