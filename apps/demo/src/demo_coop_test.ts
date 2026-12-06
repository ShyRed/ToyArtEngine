/**
 * The demo's local co-op slice (M20 §13.3) headless: the Project allows two Local Players; Player
 * 2 joins on the Tabletop with a Character from the Player Prefab with Player 1's Level patch
 * (top-down mode, the Tabletop's fall respawn point); both Levels have a Group Camera (Tabletop push, Shelf 1 catchUp along +X);
 * a fall with two Players respawns beside the other Player; a gear counts for the Player who took
 * it, its rumble goes to that Player and that Player's HUD panel shows the count; the pause menu's Leave button removes Player 2 (and is
 * absent while Player 1 is alone).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { type HeadlessGame, setLogLevel, teleport, type Vec3 } from "@toyart/engine";
import { entityByUid, playerPosition, startDemo, stepUntil } from "./testing/demo_test_kit.ts";
import { byId, startDemoUi, tap } from "./testing/demo_ui_test_kit.ts";
import { leavingPlayer } from "./ui/pause_menu.ts";
import { mountPlayerParts, PLAYER_PARTS_CLASS } from "./ui/player_parts.ts";

setLogLevel("physics", "error");

/** Joins Player 2 on device `none` and steps until its Character exists. */
async function joinPlayer2(game: HeadlessGame): Promise<number> {
  game.localPlayers.join({ kind: "none" });
  await stepUntil(game, () => game.localPlayers.character(1) !== null, 5, "Player 2's spawn");
  game.step(2);
  return game.localPlayers.character(1)!;
}

function positionOf(game: HeadlessGame, id: number): Readonly<Vec3> {
  return game.world.get(id as never)!.transform!.position;
}

function groundDistance(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

Deno.test("Player 2 joins on the Tabletop beside Player 1, in Player 1's top-down mode", async () => {
  const game = await startDemo("level.tabletop");
  try {
    assertEquals(game.localPlayers.max, 2);
    const p2 = await joinPlayer2(game);
    const entity = game.world.get(p2 as never)!;
    assertEquals(entity.prefabInstance?.prefab, "prefab.windup-player");
    assertEquals(entity.playerInput?.slot, 1);
    assertEquals(entity.characterController?.movement.mode, "topDown");
    assertEquals(entity.fallRespawn?.point, { x: 0, y: 0.5, z: 5 }, "the Tabletop's safe point");
    assert(groundDistance(positionOf(game, p2), playerPosition(game)) < 3, "beside Player 1");
  } finally {
    game.stop();
  }
});

Deno.test("both Levels have a Group Camera: push on the Tabletop, catchUp along +X on Shelf 1", async () => {
  for (
    const [level, rule, progress] of [
      ["level.tabletop", "push", { x: 0, y: 0, z: 0 }],
      ["level.shelf-one", "catchUp", { x: 1, y: 0, z: 0 }],
    ] as const
  ) {
    const game = await startDemo(level);
    try {
      const camera = entityByUid(game, "camera")!;
      assertEquals(camera.groupCamera?.keepInFrame, rule, level);
      assertEquals(camera.groupCamera?.progress, progress, level);
    } finally {
      game.stop();
    }
  }
});

Deno.test("with two Players, a fall respawns beside the other Player", async () => {
  const game = await startDemo("level.tabletop");
  try {
    const p2 = await joinPlayer2(game);
    const p1 = playerPosition(game);
    teleport(game.world, p2 as never, { x: p1.x + 20, y: -20, z: p1.z });
    game.step(2);
    assert(
      groundDistance(positionOf(game, p2), playerPosition(game)) < 3,
      `back beside Player 1, at ${JSON.stringify(positionOf(game, p2))}`,
    );
    assert(positionOf(game, p2).y > -1, "above the floor");
  } finally {
    game.stop();
  }
});

Deno.test("a gear counts for the Player who took it, and its rumble goes to that Player", async () => {
  const game = await startDemo("level.tabletop");
  try {
    const p2 = await joinPlayer2(game);
    const gear = entityByUid(game, "tabletop-gear-1")!;
    teleport(game.world, p2 as never, { ...gear.transform!.position });
    const progress = game.world.resource("progress");
    await stepUntil(game, () => progress.collectedBySlot[1] === 1, 30, "Player 2's pickup");
    assertEquals(progress.collectedBySlot[0], 0);
    assert(progress.collected.has("tabletop-gear-1"), "the shared progress counts it too");
    assertEquals(game.world.resource("haptics").lastPlay?.slot, 1);
  } finally {
    game.stop();
  }
});

Deno.test("the pause menu's Leave button removes Player 2 and is absent alone", async () => {
  const { game, document } = await startDemoUi();
  try {
    tap(game, "menuConfirm"); // Play
    assertEquals(leavingPlayer(game.world, 0), null);
    tap(game, "pause");
    assertEquals(document.querySelectorAll("#demo-leave").length, 0, "no Leave alone");
    tap(game, "menuBack");
    assertEquals(game.ui.screens.names, []);

    game.localPlayers.join({ kind: "none" });
    game.step(3);
    assertEquals(leavingPlayer(game.world, 0), 1);
    tap(game, "pause");
    const leave = byId(document, "demo-leave");
    assertEquals(leave.getAttribute("data-toy-text"), "menu.leavePlayer");
    assertEquals(JSON.parse(leave.getAttribute("data-toy-args")!), { n: 2 });
    leave.click();
    game.step(2);
    assertEquals(game.localPlayers.count, 1, "Player 2 left");
    assertEquals(game.ui.screens.names, [], "the menu closed");
  } finally {
    game.stop();
  }
});

Deno.test("each Player's HUD panel shows the parts that Player collected", async () => {
  const { game } = await startDemoUi({ title: false });
  try {
    const remove = mountPlayerParts(game.ui, game.localPlayers);
    const p2 = await joinPlayer2(game);
    const gear = entityByUid(game, "tabletop-gear-2")!;
    teleport(game.world, p2 as never, { ...gear.transform!.position });
    const progress = game.world.resource("progress");
    await stepUntil(game, () => progress.collectedBySlot[1] === 1, 30, "Player 2's pickup");
    game.step(1); // the text flush
    const text = (slot: 0 | 1) =>
      (game.localPlayers.hud(slot) as unknown as {
        querySelector(s: string): { textContent: string } | null;
      }).querySelector(`.${PLAYER_PARTS_CLASS}`)?.textContent;
    assertEquals(text(1), "1 part");
    assertEquals(text(0), "0 parts");
    remove();
    assertEquals(text(1), undefined, "removed");
  } finally {
    game.stop();
  }
});
