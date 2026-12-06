/**
 * The Level fade (M04 §6.7, §14.5; M05 §4.1): `interpolateFade` blends the last two Ticks'
 * `level.fade` by the Frame alpha (clamped, rounded), and the Overlay's `fade` layer, named
 * `engine-fade` and painted with `--toy-fade`, follows a code Level's Tick-counted fade. Since
 * M16 (§6.3) it shows max(`level.fade`, `screenFade.value`) when the kit registers `screenFade`.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, defineLevel } from "../../mod.ts";
import { kitPlugins } from "../kit/kit_plugin.ts";
import { combinedFade, createLevelFade, interpolateFade, LEVEL_FADE_SLOT } from "./level_fade.ts";

Deno.test("interpolateFade blends by alpha, clamps and rounds", () => {
  assertEquals(interpolateFade(0, 1, 0.25), 0.25);
  assertEquals(interpolateFade(1, 0.5, 0.5), 0.75);
  assertEquals(interpolateFade(0, 1, 2), 1);
  assertEquals(interpolateFade(0.2, 0.2, 0.7), 0.2);
  assertEquals(interpolateFade(0, 1 / 3, 1), 0.333);
});

/** A minimal stand-in for the fade layer element (Deno tests have no DOM). */
class FakeLayer {
  readonly attributes = new Map<string, string>();
  readonly style = { opacity: "", visibility: "", background: "" };
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
}

Deno.test("the fade layer follows a fade transition's Tick-counted level.fade", async () => {
  const other = defineLevel({ name: "other" });
  const game = createGame({ headless: true, level: defineLevel({ name: "first" }) });
  await game.start();
  try {
    const element = new FakeLayer();
    const fade = createLevelFade(game.world, element);
    assertEquals(fade.element, element);
    assertEquals(element.attributes.get("data-toyart-slot"), LEVEL_FADE_SLOT);
    assertEquals(element.style.background, "var(--toy-fade, #1b1a2a)");
    assertEquals(element.style.visibility, "hidden");

    game.world.resource("level").request(other, { transition: { kind: "fade", durationS: 0.1 } });
    game.step(3); // 3 of 6 fade-out Ticks
    fade.update();
    assertEquals(element.style.opacity, "0.5");
    assertEquals(element.style.visibility, "visible");
    game.step(15); // out, switch, in
    fade.update();
    assertEquals(game.world.resource("level").current, "other");
    assertEquals(element.style.opacity, "0");
    assertEquals(element.style.visibility, "hidden");
    element.style.opacity = "0.4";
    fade.dispose();
    assertEquals(element.style.opacity, "0", "dispose clears the opacity the fade wrote");
  } finally {
    game.stop();
  }
});

Deno.test("with the kit's screenFade Resource the layer shows max(level.fade, screenFade)", async () => {
  const game = createGame({
    headless: true,
    level: defineLevel({ name: "first" }),
    plugins: [kitPlugins.checkpoints()],
  });
  await game.start();
  try {
    const element = new FakeLayer();
    const fade = createLevelFade(game.world, element);
    const screenFade = game.world.resource("screenFade") as { value: number };
    screenFade.value = 0.6;
    fade.update();
    assertEquals(element.style.opacity, "0.6", "a change between Frames shows at once");
    assertEquals(element.style.visibility, "visible");
    screenFade.value = 0;
    fade.update();
    assertEquals(element.style.opacity, "0");
    assertEquals(combinedFade(game.world)(), 0);
  } finally {
    game.stop();
  }
});

Deno.test("without the kit the combined fade is level.fade", () => {
  const game = createGame({ headless: true, level: defineLevel({ name: "plain" }) });
  try {
    assertEquals(combinedFade(game.world)(), game.world.resource("level").fade);
  } finally {
    game.stop();
  }
});
