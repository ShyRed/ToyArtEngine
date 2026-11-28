/**
 * Level style (M03 contract §12.3, §11.4): `LevelDefinition.style` is applied at Level load after
 * the Perspective and before entities spawn, instantly (`style.set`) without `styleTransition` or
 * with durationS 0, as a `style.transition` otherwise; an invalid style (TAE4003, TAE4005) and a
 * transition that would change `camera.projection` (TAE4012) throw before anything changes.
 *
 * @module
 */

import { assert, assertEquals, assertRejects } from "@std/assert";
import {
  createGame,
  defineLevel,
  type HeadlessGame,
  isToyArtError,
  type LevelDefinition,
  setLogLevel,
  storybookPreset,
  styleChannel,
  type StylePreset,
} from "../mod.ts";

const OUTLINE_WIDTH = styleChannel("outline.widthPx");

/** A started headless Game (default style Diorama), with `stylePresets`. */
async function startedGame(stylePresets: readonly StylePreset[] = []): Promise<HeadlessGame> {
  const game = createGame({ headless: true, stylePresets });
  await game.start();
  return game;
}

/** Stop the Game and put the global log level back. */
function finish(game: HeadlessGame): void {
  game.stop();
  setLogLevel("*", "info");
}

const plainLevel = (extra: Partial<LevelDefinition> = {}): LevelDefinition =>
  defineLevel({ name: "styled", entities: [{ name: { value: "toy" }, transform: {} }], ...extra });

Deno.test("a Level without style leaves the style unchanged", async () => {
  const game = await startedGame();
  try {
    game.style.set("storybook");
    await game.loadLevel(plainLevel());
    assertEquals(game.style.base.blend, { storybook: 1 });
  } finally {
    finish(game);
  }
});

Deno.test("a Level style without styleTransition (or durationS 0) is set at once, before entities spawn", async () => {
  for (const styleTransition of [undefined, { durationS: 0 }]) {
    const game = await startedGame();
    try {
      let seenDuringSetup: Readonly<Record<string, number>> | null = null;
      await game.loadLevel(plainLevel({
        style: { blend: { diorama: 0.5, storybook: 0.5 } },
        styleTransition,
        setup: (world) => {
          seenDuringSetup = world.resource("style").base.blend;
        },
      }));
      assertEquals(seenDuringSetup, { diorama: 0.5, storybook: 0.5 }, "applied before setup");
      assertEquals(game.style.transitioning, false);
      assertEquals(Array.from(game.style.previousVector), Array.from(game.style.vector));
    } finally {
      finish(game);
    }
  }
});

Deno.test("a Level styleTransition fades the style over Ticks", async () => {
  const game = await startedGame();
  try {
    const from = game.style.vector[OUTLINE_WIDTH];
    await game.loadLevel(plainLevel({
      style: "storybook",
      styleTransition: { durationS: 0.5, ease: "linear" },
    }));
    assert(game.style.transitioning, "transitioning after the load");
    game.step(15); // half of the 30 Ticks
    const target = storybookPreset.outline.widthPx;
    const halfway = game.style.vector[OUTLINE_WIDTH];
    assert(Math.abs(halfway - (from + target) / 2) < 0.05 * Math.abs(target - from) + 1e-9);
    game.step(20);
    assertEquals(game.style.transitioning, false);
    assertEquals(game.style.vector[OUTLINE_WIDTH], target);
  } finally {
    finish(game);
  }
});

Deno.test("an invalid Level style throws before anything changes (TAE4003, TAE4005)", async () => {
  const game = await startedGame();
  try {
    await game.loadLevel(plainLevel({ name: "first" }));
    const before = game.world.size;
    for (
      const [style, code] of [
        ["storybok", "TAE4003"],
        [{ blend: { diorama: 0 } }, "TAE4005"],
      ] as const
    ) {
      const error = await assertRejects(() =>
        game.loadLevel(plainLevel({ name: "broken", style: style as never }))
      );
      assert(isToyArtError(error) && error.code === code, `${JSON.stringify(style)} -> ${code}`);
      assertEquals(game.world.size, before, "nothing despawned");
      assertEquals(game.world.resource("level").current, "first");
    }
  } finally {
    finish(game);
  }
});

Deno.test("a Level styleTransition to another camera.projection throws TAE4012 first; an instant set may change it", async () => {
  const nearOrtho: StylePreset = {
    ...structuredClone(storybookPreset),
    id: "flatLook",
    camera: { ...structuredClone(storybookPreset.camera), projection: "nearOrtho" },
  };
  const game = await startedGame([nearOrtho]);
  try {
    await game.loadLevel(plainLevel({ name: "first" }));
    const error = await assertRejects(() =>
      game.loadLevel(plainLevel({
        name: "flat",
        style: { blend: { flatLook: 1 } },
        styleTransition: { durationS: 1 },
      }))
    );
    assert(isToyArtError(error) && error.code === "TAE4012", String(error));
    assertEquals(game.world.resource("level").current, "first", "nothing changed");
    await game.loadLevel(plainLevel({ name: "flat", style: { blend: { flatLook: 1 } } }));
    assertEquals(game.style.preset.camera.projection, "nearOrtho");
  } finally {
    finish(game);
  }
});
