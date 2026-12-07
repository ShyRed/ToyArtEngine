/**
 * Off-screen arrows and Player badges (M20 contract §10.3, §10.4, §15.1) on the fake document with
 * a fake `UiProjector` (Overlay px = 100 px per metre from the viewport centre): a Character right
 * of the viewport gets its arrow at the right edge pointing right, hidden again once in view; the
 * badges follow each Character while two Players are joined, and `enabled` false removes them.
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, type Entity, type HeadlessGame, setLogLevel } from "../../mod.ts";
import type { OverlayPoint, UiProjector } from "@toyart/ui";
import { FakeUiDocument } from "../../../ui/src/testing/fake_dom.ts";
import {
  coopLevel,
  type FakePad,
  fakePad,
  slotCharacter,
  SOUTH,
  tap,
} from "./local_coop_test_kit.ts";
import type { LocalCoopView } from "./local_coop_types.ts";
import { ARROW_INSET_PX, OffscreenArrows } from "./offscreen_arrows.ts";
import { PlayerBadges } from "./player_badges.ts";

setLogLevel("physics", "error");

const WIDTH = 800;
const HEIGHT = 600;

/** Overlay px: 100 per metre of x and z around the viewport centre. */
const projector: UiProjector = {
  projectEntity(entity: Entity, _offset, out: OverlayPoint): boolean {
    const position = entity.transform!.position;
    out.x = WIDTH / 2 + position.x * 100;
    out.y = HEIGHT / 2 + position.z * 100;
    out.depth = 1;
    return true;
  },
  projectPoint(position, out): boolean {
    out.x = WIDTH / 2 + position.x * 100;
    out.y = HEIGHT / 2 + position.z * 100;
    out.depth = 1;
    return true;
  },
};

const view: LocalCoopView = {
  aspect: () => WIDTH / HEIGHT,
  projector,
  viewportWidth: () => WIDTH,
  viewportHeight: () => HEIGHT,
};

/** Two joined Players: p1 in view at the centre, p2 10 m to the right (off screen). */
async function twoPlayers(): Promise<HeadlessGame> {
  const pads: FakePad[] = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level: coopLevel("markers", [slotCharacter(0, 0), slotCharacter(1, 10)]),
    ui: { document: new FakeUiDocument() },
    localPlayers: { max: 2, arrows: false, badges: false },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  pads[0].stick(0.9, 0);
  game.step(1);
  pads[0].stick(0, 0);
  tap(game, pads[1], SOUTH);
  assertEquals(game.localPlayers.count, 2);
  return game;
}

Deno.test("an off-screen Character gets an edge arrow toward it, hidden once in view", async () => {
  const game = await twoPlayers();
  try {
    const arrows = new OffscreenArrows(game.world, () => view);
    arrows.frame(true);
    assertEquals(arrows.arrowOf(0), null, "p1 is in view: no arrow made");
    const arrow = arrows.arrowOf(1)!;
    assert(arrow !== null);
    assertEquals(arrow.hasAttribute("hidden"), false);
    assertEquals(arrow.getAttribute("data-player"), "2");
    // A11Y-02 (M18 §13.2): the arrow shows the Player number besides the Player Colour.
    assertEquals(arrow.textContent, "2");
    assertEquals(arrow.style.getPropertyValue("--toy-arrow-x"), String(WIDTH - ARROW_INSET_PX));
    assertEquals(arrow.style.getPropertyValue("--toy-arrow-angle"), "0");

    const p2 = game.world.get(game.localPlayers.character(1)!)!;
    p2.transform!.position.x = 1;
    arrows.frame(true);
    assertEquals(arrow.hasAttribute("hidden"), true, "in view again");
    p2.transform!.position.x = 10;
    arrows.frame(false);
    assertEquals(arrow.hasAttribute("hidden"), true, "disabled hides every arrow");
    arrows.dispose();
  } finally {
    game.stop();
  }
});

Deno.test("badges follow each joined Player's Character and go when disabled", async () => {
  const game = await twoPlayers();
  try {
    const badges = new PlayerBadges(game.world);
    badges.frame(true);
    assertEquals(badges.entityOf(0), game.localPlayers.character(0));
    assertEquals(badges.entityOf(1), game.localPlayers.character(1));
    // A11Y-02 (M18 §13.2): each badge shows its Player number, never the colour alone.
    const chips = (game.ui.document as FakeUiDocument).querySelectorAll(".toy-player-badge");
    assertEquals(chips.map((chip) => chip.textContent).sort(), ["P1", "P2"]);
    assertEquals(chips.map((chip) => chip.getAttribute("data-player")).sort(), ["1", "2"]);
    badges.frame(false);
    assertEquals(badges.entityOf(0), null);
    assertEquals(badges.entityOf(1), null);
    badges.dispose();
  } finally {
    game.stop();
  }
});
