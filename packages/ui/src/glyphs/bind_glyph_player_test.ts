/**
 * Glyphs per Local Player (M20 §5): `bindGlyph(..., { player })` and the `player` attribute follow
 * that Player's Active Device and Bindings; a Glyph without a Player follows the Menu Owner.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { parseBindingString } from "@toyart/input";
import { defineScreen } from "../screens/define_screen.ts";
import { FakePlayerInput, installFakeDriver } from "../testing/fake_local_players.ts";
import { createTestUi } from "../testing/ui_test_kit.ts";
import { bindGlyph, type GlyphAttributes } from "./bind_glyph.ts";

const JUMP: GlyphAttributes = { action: "jump", control: null, device: null, label: null };
const emptyScreen = defineScreen({ name: "empty", doc: "Test Screen.", mount: () => {} });

Deno.test("a Glyph bound to a Player follows that Player; without one it follows the Menu Owner", () => {
  const { game, ui, document } = createTestUi();
  try {
    const driver = installFakeDriver(game.world);
    const second = new FakePlayerInput();
    second.glyphBinding = parseBindingString("Gamepad.South");
    driver.add(1, second);
    const byOption = document!.createElement("toy-glyph");
    const byAttribute = document!.createElement("toy-glyph");
    const menu = document!.createElement("toy-glyph");
    for (const element of [byOption, byAttribute, menu]) ui.mount("bottom", element);
    bindGlyph(ui, byOption, JUMP, { player: 1 });
    bindGlyph(ui, byAttribute, { ...JUMP, player: "1" });
    bindGlyph(ui, menu, JUMP);
    game.step(1);
    for (const element of [byOption, byAttribute]) {
      assertEquals(element.getAttribute("data-device"), "gamepad");
      assertEquals(element.getAttribute("data-control"), "Gamepad.South");
    }
    assertEquals(menu.getAttribute("data-device"), "keyboardMouse", "slot 0 owns no Screen yet");
    assertEquals(menu.getAttribute("data-control"), "Space");
    ui.screens.push(emptyScreen, undefined, { player: 1 });
    game.step(1);
    assertEquals(menu.getAttribute("data-device"), "gamepad", "the Menu Owner's device");
    ui.screens.pop();
    game.step(1);
    assertEquals(menu.getAttribute("data-device"), "keyboardMouse");
  } finally {
    game.stop();
  }
});
