/**
 * Tests of the HUD Quality Preset menu (M03 contract §13.5) with stand-ins for the `<select>` and
 * `game.renderer`, in a headless Game whose frame phases run the menu's System.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import { createGame, type HeadlessGame, type QualityLevel } from "@toyart/engine";
import {
  createQualityMenu,
  isQualityLevel,
  type QualityRenderer,
  type QualitySelect,
} from "./quality_menu.ts";

/** A `<select>` stand-in: `pick` is what a Player choosing an entry does. */
class FakeSelect implements QualitySelect {
  value = "";
  disabled = false;
  blurs = 0;
  #listener: (() => void) | null = null;
  addEventListener(_type: "change", listener: () => void): void {
    this.#listener = listener;
  }
  blur(): void {
    this.blurs++;
  }
  pick(value: string): void {
    this.value = value;
    this.#listener?.();
  }
}

/** A renderer stand-in whose switches finish when the test calls `finishSwitch`. */
class FakeRenderer implements QualityRenderer {
  quality: QualityLevel = "high";
  qualitySwitching = false;
  autoQuality = true;
  readonly requests: QualityLevel[] = [];
  #finish: (() => void) | null = null;
  setQuality(level: QualityLevel): Promise<void> {
    this.requests.push(level);
    return new Promise((resolve) => {
      this.#finish = () => {
        this.quality = level;
        this.qualitySwitching = false;
        resolve();
      };
    });
  }
  /** The switch starts at the next Frame boundary, then compiles. */
  startSwitch(): void {
    this.qualitySwitching = true;
  }
  async finishSwitch(): Promise<void> {
    this.#finish?.();
    await Promise.resolve(); // let the menu's promise callbacks run
    await Promise.resolve();
  }
}

async function startMenu() {
  const select = new FakeSelect();
  const renderer = new FakeRenderer();
  const menu = createQualityMenu(select);
  const game: HeadlessGame = createGame({ headless: true, plugins: [menu.plugin] });
  await game.start();
  menu.connect(renderer);
  const frame = () => game.advance(1 / 60); // frame phases run demoQuality.syncMenu
  return { select, renderer, game, frame };
}

Deno.test("isQualityLevel accepts low, medium and high only", () => {
  assertEquals(["low", "medium", "high", "auto", "ultra"].map(isQualityLevel), [
    true,
    true,
    true,
    false,
    false,
  ]);
});

Deno.test("the menu shows the Quality Preset in use as soon as it is connected", async () => {
  const { select, game } = await startMenu();
  assertEquals(select.value, "high");
  game.stop();
});

Deno.test("picking an entry switches the renderer, stops auto quality and disables the menu meanwhile", async () => {
  const { select, renderer, game, frame } = await startMenu();
  select.pick("low");
  assertEquals(renderer.requests, ["low"]);
  assertEquals(renderer.autoQuality, false);
  assertEquals(select.blurs, 1, "focus goes back to the game");
  frame(); // before the switch starts: still disabled, still showing the pick
  assertEquals([select.disabled, select.value], [true, "low"]);
  renderer.startSwitch();
  frame();
  assertEquals([select.disabled, select.value], [true, "low"]);
  await renderer.finishSwitch();
  frame();
  assertEquals([select.disabled, select.value], [false, "low"]);
  game.stop();
});

Deno.test("the menu follows a Quality change it did not make (automatic step-down)", async () => {
  const { select, renderer, game, frame } = await startMenu();
  renderer.quality = "medium";
  frame();
  assertEquals([select.disabled, select.value], [false, "medium"]);
  game.stop();
});

Deno.test("an unknown entry value does nothing", async () => {
  const { select, renderer, game, frame } = await startMenu();
  select.pick("ultra");
  assertEquals(renderer.requests, []);
  assertEquals(renderer.autoQuality, true);
  frame();
  assertEquals(select.value, "high");
  game.stop();
});
