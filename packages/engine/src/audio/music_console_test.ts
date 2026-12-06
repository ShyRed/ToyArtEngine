/**
 * The music Console Commands (M15 contract §11.4) on a headless Game: the facade keeps the
 * intensity, the calls succeed as no-ops, and bad arguments are refused.
 *
 * @module
 */

import { assert, assertEquals, assertMatch } from "@std/assert";
import { createGame } from "../create_game.ts";

Deno.test("the music commands run on a headless Game", async () => {
  const game = createGame({ headless: true });
  try {
    const intensity = await game.commands.run("music.intensity 0.8");
    assert(intensity.ok, intensity.error?.message);
    assertEquals(game.audio.music.intensity, 0.8);
    assertEquals((await game.commands.run("music.intensity 2")).ok, false);

    const style = await game.commands.run("music.style cozy-village meadow");
    assert(style.ok, style.error?.message);
    assertMatch(style.output, /cozy-village \(area meadow\)/);

    assert((await game.commands.run("music.layer melody on")).ok);
    assert((await game.commands.run("music.layer melody auto")).ok);
    assertEquals((await game.commands.run("music.layer melody maybe")).ok, false);

    assert((await game.commands.run("music.section B")).ok);
    assert((await game.commands.run("music.midi midi.shop-tune")).ok);
    const notMidi = await game.commands.run("music.midi audio.theme");
    assertEquals(notMidi.error?.code, "TAE9813");
    assert((await game.commands.run("music.stop")).ok);

    const stats = await game.commands.run("music.stats");
    assert(stats.ok);
    assertEquals(JSON.parse(stats.output).source, "none");
  } finally {
    game.stop();
  }
});
