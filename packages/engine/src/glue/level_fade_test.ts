/**
 * The Level fade slot (M04 §6.7, §14.5): `interpolateFade` blends the last two Ticks' `level.fade`
 * by the Frame alpha (clamped, rounded), and the slot element is a full-screen, non-interactive
 * Overlay `div` named `engine-fade` whose opacity follows a code Level's Tick-counted fade.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, defineLevel } from "../../mod.ts";
import { createLevelFade, interpolateFade, LEVEL_FADE_SLOT } from "./level_fade.ts";

Deno.test("interpolateFade blends by alpha, clamps and rounds", () => {
  assertEquals(interpolateFade(0, 1, 0.25), 0.25);
  assertEquals(interpolateFade(1, 0.5, 0.5), 0.75);
  assertEquals(interpolateFade(0, 1, 2), 1);
  assertEquals(interpolateFade(0.2, 0.2, 0.7), 0.2);
  assertEquals(interpolateFade(0, 1 / 3, 1), 0.333);
});

/** A minimal stand-in for a DOM element (Deno tests have no DOM). */
function fakeOverlayRoot() {
  const children: FakeElement[] = [];
  const ownerDocument = { createElement: () => new FakeElement() };
  return { children, ownerDocument, append: (child: FakeElement) => children.push(child) };
}

class FakeElement {
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, string> = {};
  removed = false;
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  remove(): void {
    this.removed = true;
  }
}

Deno.test("the engine-fade slot follows a fade transition's Tick-counted level.fade", async () => {
  const other = defineLevel({ name: "other" });
  const game = createGame({ headless: true, level: defineLevel({ name: "first" }) });
  await game.start();
  try {
    const root = fakeOverlayRoot();
    const fade = createLevelFade(game.world, root as unknown as HTMLElement);
    const element = root.children[0];
    assertEquals(element.attributes.get("data-toyart-slot"), LEVEL_FADE_SLOT);
    assertEquals(element.style.cssText.includes("pointer-events:none"), true);
    assertEquals(element.style.cssText.includes("var(--toyart-fade, #1b1a2a)"), true);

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
    fade.dispose();
    assertEquals(element.removed, true);
  } finally {
    game.stop();
  }
});
