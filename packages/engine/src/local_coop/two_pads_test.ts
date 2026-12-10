/**
 * M20 exit criterion 1 (§15.1, invariant 3): a headless Game with `localPlayers.max` 2 and two fake
 * standard gamepads through `devices.getGamepads`. Pad 1's South joins Player 2 within the Frame;
 * then pad 0 moves only Character 1 and pad 1 only Character 2 (they walk apart, never touching).
 *
 * @module
 */

import { assert, assertEquals } from "@std/assert";
import { createGame, setLogLevel } from "../../mod.ts";
import { coopLevel, fakePad, slotCharacter, SOUTH } from "./local_coop_test_kit.ts";

setLogLevel("physics", "error");

const level = coopLevel("twoPads", [slotCharacter(0, -2), slotCharacter(1, 2)]);

Deno.test("two pads drive two Player Characters independently", async () => {
  const pads = [fakePad(), fakePad()];
  const game = createGame({
    headless: true,
    level,
    localPlayers: { max: 2 },
    devices: { getGamepads: () => pads },
  });
  await game.start();
  await game.loadAutomation();
  try {
    const position = (name: string) => {
      const [id] = game.automation!.find({ name });
      return { ...game.world.get(id as never)!.transform!.position };
    };
    // Slot 0 starts using pad 0 (its Active Device becomes that gamepad).
    pads[0].stick(0.9, 0);
    game.step(1);
    pads[0].stick(0, 0);
    game.step(10);
    assertEquals(game.localPlayers.count, 1);

    pads[1].set(SOUTH, true);
    game.step(1);
    assertEquals(game.localPlayers.count, 2, "pad 1's South joined Player 2 in that Frame");
    assertEquals(game.localPlayers.player(1)?.device, { kind: "gamepad", pad: 1 });
    pads[1].set(SOUTH, false);
    game.step(30);

    const p1Before = position("p1");
    const p2Before = position("p2");
    pads[0].stick(-1, 0);
    game.step(30);
    pads[0].stick(0, 0);
    const p1Moved = position("p1");
    const p2Still = position("p2");
    assert(p1Moved.x - p1Before.x < -1, `pad 0 moves Character 1 (${p1Before.x} -> ${p1Moved.x})`);
    assert(Math.abs(p2Still.x - p2Before.x) < 1e-3, "pad 0 never reaches Character 2");
    game.step(30);

    const p1Rest = position("p1");
    pads[1].stick(1, 0);
    game.step(30);
    pads[1].stick(0, 0);
    assert(position("p2").x - p2Still.x > 1, "pad 1 moves Character 2");
    assert(Math.abs(position("p1").x - p1Rest.x) < 1e-3, "pad 1 never reaches Character 1");
    assertEquals(game.localPlayers.character(1), game.automation!.find({ name: "p2" })[0]);
  } finally {
    game.stop();
  }
});

Deno.test("with max 1 the co-op Systems are not scheduled and join fails with TAE3020", async () => {
  const game = createGame({ headless: true, level });
  await game.start();
  await game.loadAutomation();
  try {
    assert(!game.printSystems().includes("engine.groupFraming"));
    assertEquals(game.localPlayers.max, 1);
    let code = "";
    try {
      game.localPlayers.join({ kind: "none" });
    } catch (error) {
      code = (error as { code?: string }).code ?? "";
    }
    assertEquals(code, "TAE3020");
  } finally {
    game.stop();
  }
});
