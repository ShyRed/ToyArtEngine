/**
 * `engine.feelTriggers` (M03 contract §12.4) and exit criterion 6 (§16.1): headless, real Rapier,
 * a platformer Character Controller falls onto the ground, `characterLanded` fires and, from the
 * next Tick on, the Player's `feelPose` follows the land curve with feel-profile amounts: Diorama
 * reaches 0.82 at full landing speed, Storybook 0.70, both back to 1 after 0.23 s; XZ = 1/√y and the
 * pivot is the base. Slower landings squash less; a jump stretches.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  createGame,
  defineLevel,
  type EntityId,
  type HeadlessGame,
  setLogLevel,
  type SpawnData,
  type StyleSpec,
} from "../../mod.ts";
import { GROUND } from "../testing/test_levels.ts";
import { landingSquashIntensity } from "./feel_triggers_system.ts";

/** Ticks per second of the test Games (the default). */
const TICK_RATE = 60;
/** The land curve's length in both presets: squashS 0.05 + overshootS 0.09 + settleS 0.09. */
const LAND_DURATION_S = 0.23;

/** A platformer Player with a `squash` Component whose feet start `dropM` above the ground. */
function fallingPlayer(dropM: number): SpawnData {
  return {
    name: { value: "player" },
    transform: { position: { x: 0, y: 0.5 + dropM, z: 0 } },
    characterController: { movement: { mode: "platformer" } },
    squash: { airborne: false },
  };
}

/** What one landing produced: its speed and the Player's feelPose Y scale per Tick after it. */
interface Landing {
  readonly speed: number;
  readonly landTick: number;
  /** feelPose.scale per Tick, starting with the landing Tick. */
  readonly scales: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly pivots: readonly string[];
}

/** Drop the Player from `dropM` under `style` and record its landing. */
async function recordLanding(style: StyleSpec, dropM: number): Promise<Landing> {
  const game: HeadlessGame = createGame({
    headless: true,
    style,
    level: defineLevel({ name: "feelDrop", entities: [GROUND, fallingPlayer(dropM)] }),
  });
  try {
    await game.start();
    const player = game.world.findByName("player")!.id as EntityId;
    const landed = game.world.events.reader("characterLanded");
    let speed = -1;
    let landTick = -1;
    for (let tick = 0; tick < 4 * TICK_RATE && landTick < 0; tick++) {
      game.step(1);
      for (const event of landed.read()) {
        if (event.entity === player) {
          speed = event.speed;
          landTick = game.time.tick;
        }
      }
    }
    assert(landTick >= 0, "the Player never landed");
    const scales: { x: number; y: number; z: number }[] = [];
    const pivots: string[] = [];
    const record = () => {
      const pose = game.world.get(player)!.feelPose!;
      scales.push({ ...pose.scale });
      pivots.push(pose.pivot);
    };
    record();
    for (let i = 0; i < Math.ceil(LAND_DURATION_S * TICK_RATE) + 6; i++) {
      game.step(1);
      record();
    }
    landed.dispose();
    return { speed, landTick, scales, pivots };
  } finally {
    game.stop();
    setLogLevel("*", "info");
  }
}

/** The smallest Y scale of a landing. */
function minScaleY(landing: Landing): number {
  return Math.min(...landing.scales.map((scale) => scale.y));
}

Deno.test("landing intensity is clamp((speed − minSpeed) / (fullSpeed − minSpeed), 0, 1)", () => {
  assertEquals(landingSquashIntensity(0.5, 1, 8), 0);
  assertEquals(landingSquashIntensity(1, 1, 8), 0);
  assertAlmostEquals(landingSquashIntensity(4.5, 1, 8), 0.5, 1e-12);
  assertEquals(landingSquashIntensity(8, 1, 8), 1);
  assertEquals(landingSquashIntensity(20, 1, 8), 1);
  assertEquals(landingSquashIntensity(3, 5, 5), 0, "degenerate range: a step at fullSpeed");
  assertEquals(landingSquashIntensity(5, 5, 5), 1);
});

Deno.test("exit criterion 6: a full-speed landing squashes Diorama to 0.82 and Storybook to 0.70, back to 1 after 0.23 s", async () => {
  for (const [style, expectedMin] of [["diorama", 0.82], ["storybook", 0.70]] as const) {
    const landing = await recordLanding(style, 4);
    assert(landing.speed >= 8, `a 4 m drop lands at full speed (got ${landing.speed} m/s)`);
    assertAlmostEquals(minScaleY(landing), expectedMin, 0.01, `${style} minimum Y scale`);
    // The squash starts within the next Tick.
    assert(landing.scales[1].y < 1 - 1e-3, `${style}: squashing one Tick after the landing`);
    // Volume preservation and the base pivot while the curve runs.
    for (let i = 1; i < landing.scales.length; i++) {
      const scale = landing.scales[i];
      assertAlmostEquals(scale.x, 1 / Math.sqrt(scale.y), 1e-9, `${style} Tick +${i} X`);
      assertAlmostEquals(scale.z, 1 / Math.sqrt(scale.y), 1e-9, `${style} Tick +${i} Z`);
    }
    assertEquals(landing.pivots[2], "base", `${style}: the land squash pivots at the feet`);
    // Back to rest once the 0.23 s curve is over.
    const done = Math.ceil(LAND_DURATION_S * TICK_RATE) + 1;
    for (let i = done; i < landing.scales.length; i++) {
      assertAlmostEquals(landing.scales[i].y, 1, 1e-9, `${style}: rest at Tick +${i}`);
    }
  }
});

Deno.test("a slower landing squashes less, by the landing intensity", async () => {
  const full = await recordLanding("diorama", 4);
  const soft = await recordLanding("diorama", 0.6);
  const k = landingSquashIntensity(soft.speed, 1, 8);
  assert(k > 0 && k < 1, `the short drop lands between minSpeed and fullSpeed (k = ${k})`);
  // Diorama: a = 1 + (0.70 − 1) · 0.6 · k.
  assertAlmostEquals(minScaleY(soft), 1 - 0.18 * k, 0.01);
  assert(minScaleY(soft) > minScaleY(full));
});

Deno.test("a jump stretches an Entity with a squash Component; Entities without one are untouched", async () => {
  const game = createGame({
    headless: true,
    level: defineLevel({
      name: "feelJump",
      entities: [
        GROUND,
        { ...fallingPlayer(0), playerInput: {} },
        {
          name: { value: "plain" },
          transform: { position: { x: 3, y: 0.5, z: 0 } },
          characterController: { movement: { mode: "platformer" } },
        },
      ],
    }),
  });
  try {
    await game.start();
    game.step(10);
    const player = game.world.findByName("player")!;
    game.input.press("jump", { ticks: 2 });
    for (let i = 0; i < 4 && player.squash?.kind !== "jump"; i++) game.step(1);
    assertEquals(player.squash?.kind, "jump");
    assertEquals(player.squash?.intensity, 1);
    game.step(1);
    assert(player.feelPose!.scale.y > 1, "stretched after the takeoff");
    assertEquals(game.world.findByName("plain")!.squash, undefined);
  } finally {
    game.stop();
    setLogLevel("*", "info");
  }
});
