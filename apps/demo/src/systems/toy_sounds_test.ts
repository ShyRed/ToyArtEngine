/**
 * The demo's toy sounds (M14 §17.2): a jump plays `feel.jump` and the landing `feel.land` at the
 * Player, a gear pickup plays `feel.pickup` at the gear, and slow landings are softer. Headless
 * audio plays nothing, so the test records the calls on the `audio` Resource (`game.audio`).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import type { HeadlessGame } from "@toyart/engine";
import { entityByUid, playerOf, startDemo, stepUntil } from "../testing/demo_test_kit.ts";
import { landingVolumeDb } from "./toy_sounds.ts";

/** One recorded `play(ref, options)` call. */
interface PlayCall {
  readonly ref: string;
  readonly options?: { readonly entity?: unknown; readonly position?: unknown };
}

/** Replaces `play` on the Game's audio Resource with a recorder. */
function recordPlays(game: HeadlessGame): PlayCall[] {
  const plays: PlayCall[] = [];
  const audio = game.world.resource("audio");
  Object.defineProperty(audio, "play", {
    configurable: true,
    value: (ref: string, options?: PlayCall["options"]) => {
      plays.push({ ref, options });
      return 0;
    },
  });
  return plays;
}

Deno.test("landingVolumeDb: softer for slow landings, full from 8 m/s", () => {
  assertEquals(landingVolumeDb(0), -12);
  assertEquals(landingVolumeDb(4), -6);
  assertEquals(landingVolumeDb(8), 0);
  assertEquals(landingVolumeDb(20), 0);
});

Deno.test("a jump plays feel.jump and its landing feel.land at the Player", async () => {
  const game = await startDemo("level.shelf-one");
  try {
    await stepUntil(game, () => playerOf(game).characterState!.grounded, 10, "standing");
    const plays = recordPlays(game);
    game.input.press("jump", { ticks: 10 });
    await stepUntil(game, () => plays.some((play) => play.ref === "feel.land"), 120, "landing");
    const player = playerOf(game);
    assertEquals(plays.map((play) => play.ref), ["feel.jump", "feel.land"]);
    assert(plays.every((play) => play.options?.entity === player), "both at the Player");
  } finally {
    game.stop();
  }
});

Deno.test("collecting a gear plays feel.pickup at the gear", async () => {
  const game = await startDemo("level.shelf-one");
  try {
    const plays = recordPlays(game);
    const gear = entityByUid(game, "shelf-one-gear-1")!;
    const at = { ...gear.transform!.position };
    game.input.setAxis("move", { x: 1, y: 0 }, { ticks: 60 });
    await stepUntil(game, () => game.world.resource("progress").collected.size === 1, 60, "gear");
    const pickup = plays.find((play) => play.ref === "feel.pickup");
    assert(pickup !== undefined, `plays: ${JSON.stringify(plays.map((play) => play.ref))}`);
    assertEquals(pickup.options?.position, at);
  } finally {
    game.stop();
  }
});
