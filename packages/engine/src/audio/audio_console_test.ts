/**
 * The audio Console Commands (M14 contract §16.5): the patch merge and parse rules, and the four
 * commands on a Game (headless: defined but not played; running: played).
 *
 * @module
 */

import { assert, assertEquals, assertMatch, assertThrows } from "@std/assert";
import { SHIPPED_SFX_PRESETS } from "@toyart/procgen/sfx";
import { createGame } from "../create_game.ts";
import { mergeSfxPatch, parseSfxPatch } from "./audio_console.ts";

Deno.test("patches merge objects key by key and arrays of objects element by element", () => {
  const base = {
    jitter: { pitch: 0.05, volumeDb: 1 },
    layers: [{ wave: "sine", pitch: { startHz: [200, 260] } }, { wave: "noise" }],
  };
  assertEquals(
    mergeSfxPatch(base, { jitter: { pitch: 0 }, layers: [{ pitch: { startHz: 300 } }] }),
    {
      jitter: { pitch: 0, volumeDb: 1 },
      layers: [{ wave: "sine", pitch: { startHz: 300 } }, { wave: "noise" }],
    },
  );
  // Number tuples replace.
  assertEquals(mergeSfxPatch({ startHz: [200, 260] }, { startHz: [100, 120] }), {
    startHz: [100, 120],
  });
});

Deno.test("patches are JSON objects; single quotes are accepted", () => {
  assertEquals(parseSfxPatch('{"jitter":{"pitch":0}}'), { jitter: { pitch: 0 } });
  assertEquals(parseSfxPatch("{'doc':'louder'}"), { doc: "louder" });
  assertThrows(() => parseSfxPatch("[1]"));
  assertThrows(() => parseSfxPatch("{nope"));
});

Deno.test("the audio commands run on a headless Game", async () => {
  const game = createGame({ headless: true });
  try {
    const stats = await game.commands.run("audio.stats");
    assert(stats.ok);
    assertEquals(JSON.parse(stats.output).state, "unavailable");

    const play = await game.commands.run("audio.play sfx.boing");
    assert(play.ok);
    assertMatch(play.output, /Not played \(audio is unavailable\)/);

    const tweak = await game.commands.run('audio.sfx boing "{\\"jitter\\":{\\"pitch\\":0}}"');
    assert(tweak.ok, tweak.error?.message);
    assertMatch(tweak.output, /Defined sfx\.boingTweak/);
    const defined = game.audio.sfx.get("boingTweak");
    assertEquals(defined?.jitter.pitch, 0);
    assertEquals(defined?.layers, SHIPPED_SFX_PRESETS.boing.layers);

    // A Game preset keeps its name.
    const again = await game.commands.run("audio.sfx boingTweak {'jitter':{'volumeDb':3}}");
    assert(again.ok, again.error?.message);
    assertEquals(game.audio.sfx.get("boingTweak")?.jitter, { pitch: 0, volumeDb: 3 });

    const unknown = await game.commands.run("audio.sfx nope");
    assertEquals(unknown.ok, false);

    assert((await game.commands.run("audio.snapshot pause")).ok);
    assertEquals(game.audio.mixer.snapshot, "pause");
    assert((await game.commands.run("audio.snapshot none")).ok);
    assertEquals(game.audio.mixer.snapshot, null);
    const bad = await game.commands.run("audio.snapshot nope");
    assertEquals(bad.error?.code, "TAE9806");
  } finally {
    game.stop();
  }
});
