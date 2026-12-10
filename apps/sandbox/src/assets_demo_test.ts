/**
 * The sandbox assets demo headless (M04 §14.6, exit criterion 1 headless half, invariant D9):
 * `level.assets-demo` loads by Asset ID from the committed `content/` through the sandbox Project
 * Definition, its Prefab instances, variant and overrides spawn, the Player stands at the Spawn
 * Point, the Level Script adds the drop pedestal, and the skinned wind-up toy's animator blends
 * idle → walk → run by the measured controller speed with phase-synced clips. Digit8 switches to the
 * Level from a code Level. No renderer and no three.js: animation reads clip durations from the
 * manifest.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import {
  blend1dWeights,
  blendPointRate,
  captureLogs,
  createGame,
  type EntityId,
  formatDocument,
  type HeadlessGame,
  levelDocumentFromWorld,
  levelFormat,
  type MeshMeta,
  migrateDocument,
  setLogLevel,
} from "@toyart/engine";
import { sandboxProject } from "../toyart.project.ts";
import { PEDESTAL_ASSET, PEDESTAL_HINT, PEDESTAL_NAME } from "./levels/assets_demo_script.ts";
import { sandboxLevels } from "./levels/levels_by_name.ts";

const LEVEL_ID = "level.assets-demo";
const LEVEL_FILE = new URL("../content/levels/assets-demo.level.json", import.meta.url);

/** The blend points of `anim.windup-toy`'s locomotion state (§13.2): at, nativeSpeed. */
const POINTS = [
  { clip: "idle", at: 0, nativeSpeed: undefined },
  { clip: "walk", at: 2, nativeSpeed: 2 },
  { clip: "run", at: 5, nativeSpeed: 5 },
] as const;

/** The third-person Character Controller's top speed (m/s): a full stick. */
const MAX_SPEED = 6;

/** A headless sandbox Game started on the assets demo Level. */
async function startAssetsDemo(): Promise<HeadlessGame> {
  const game = createGame({ headless: true, project: sandboxProject, level: LEVEL_ID, seed: 1 });
  await game.start();
  await game.loadAutomation();
  return game;
}

/** The Entity with Stable ID `uid`, or a failed assertion. */
function byUid(game: HeadlessGame, uid: string): EntityId {
  const id = game.world.resource("stableIds").get(uid);
  assert(id !== null && id !== undefined, `no Entity with Stable ID "${uid}"`);
  return id;
}

Deno.test("level.assets-demo loads by Asset ID: Prefab instances, variant, overrides, Spawn Point, script", async () => {
  const logs = captureLogs();
  const game = createGame({
    headless: true,
    project: sandboxProject,
    level: LEVEL_ID,
    log: { "*": "warn", level: "info" },
  });
  try {
    await game.start();
    await game.loadAutomation();
    const level = game.world.resource("level");
    assertEquals([level.current, level.currentId, level.phase], ["assetsDemo", LEVEL_ID, "idle"]);
    assertEquals(game.world.resource("perspective").current, "full3d");

    // The Player Prefab instance stands at the Spawn Point (capsule center 0.5 m above the floor).
    const player = game.world.get(byUid(game, "player"))!;
    assertEquals(player.transform?.position, { x: -6, y: 0.5, z: 2 });
    assertEquals(player.model?.asset, "mesh.char-windup-toy");
    assertEquals(player.animator?.graph, "anim.windup-toy");
    assert(player.animatorPose !== undefined, "animatorPose is added with animator");
    assertEquals(player.toyLocomotion, undefined, "the clips walk: no toyLocomotion");

    // Variant (red root), its nested gear, and the Level's override on the inherited lid.
    assertEquals(game.world.get(byUid(game, "crate-red"))!.mesh?.color, "hazard");
    assertEquals(game.world.get(byUid(game, "crate-red/lid"))!.mesh?.color, "collectible");
    assertEquals(game.world.get(byUid(game, "crate-red/gear"))!.mesh?.shape, "torus");
    assertEquals(game.world.get(byUid(game, "crate-1/lid"))!.mesh?.color, "tomato");
    // The nested stack's override paints only the top lid.
    assertEquals(game.world.get(byUid(game, "stack/top/lid"))!.mesh?.color, "collectible");
    assertEquals(game.world.get(byUid(game, "stack/bottom/lid"))!.mesh?.color, "tomato");
    assertEquals(game.world.get(byUid(game, "rug"))!.model?.texture, "texture.felt-dots");

    // The Level Script spawns the pedestal (no Stable ID) and logs how to fill it.
    const [pedestal] = game.automation!.find({ name: PEDESTAL_NAME });
    assertEquals(
      (game.automation!.get(pedestal, "model") as { asset: string }).asset,
      PEDESTAL_ASSET,
    );
    assertEquals(game.assets.has(PEDESTAL_ASSET), false);
    assert(logs.records.some((r) => r.category === "level" && r.message === PEDESTAL_HINT));
    game.step(2);
    const problems = logs.records.filter((r) => r.level === "warn" || r.level === "error");
    assertEquals(problems.map((r) => r.message), [], "no warning or error");
  } finally {
    logs.dispose();
    game.stop();
    setLogLevel("level", "warn"); // log levels are process-wide; back to the headless default
  }
});

Deno.test("saving the freshly loaded assets demo reproduces the committed file (D4)", async () => {
  const game = await startAssetsDemo();
  try {
    const base = game.world.resource("level").document!;
    const saved = levelDocumentFromWorld(game.world, { base });
    // The committed file in the current Level format (one format behind differs only in formatVersion).
    const committed = migrateDocument(levelFormat, JSON.parse(await Deno.readTextFile(LEVEL_FILE)));
    assertEquals(formatDocument(saved), formatDocument(committed.body));
  } finally {
    game.stop();
  }
});

/** Locomotion pose rows of the Player as clip -> { time, weight } (weight > 0 only). */
function locomotionRows(game: HeadlessGame, player: EntityId) {
  const pose = game.world.get(player)!.animatorPose!;
  const rows = new Map<string, { time: number; weight: number }>();
  for (const row of pose.poses) {
    if (row.weight > 0) rows.set(row.clip, { time: row.time, weight: row.weight });
  }
  return { state: pose.layers[0].state, phase: pose.layers[0].phase, rows };
}

/** The measured XZ speed of the Player (the graph's `speed` param source). */
function measuredSpeed(game: HeadlessGame, player: EntityId): number {
  const velocity = game.world.get(player)!.characterState!.velocity;
  return Math.hypot(velocity.x, velocity.z);
}

Deno.test("exit 1 headless: the wind-up toy blends idle -> walk -> run by controller speed, phase-synced", async () => {
  const game = await startAssetsDemo();
  try {
    const player = byUid(game, "player");
    const meta = game.assets.entry("mesh.char-windup-toy")!.meta as unknown as MeshMeta;
    const durations = POINTS.map((point) => meta.clips[point.clip].durationS);
    const at = POINTS.map((point) => point.at);
    const fixedDelta = game.time.fixedDelta;
    const weights = new Float64Array(POINTS.length);

    for (const target of [0, 1, 3.5, 6]) {
      // Settle at the target speed (the controller accelerates at 40 m/s², so 20 Ticks suffice).
      game.input.setAxis("move", { x: target / MAX_SPEED, y: 0 }, { ticks: 31 });
      await game.stepAsync(30);
      const before = locomotionRows(game, player);
      await game.stepAsync(1);
      const after = locomotionRows(game, player);
      const speed = measuredSpeed(game, player);
      assertAlmostEquals(speed, target, 1e-6, `measured speed at ${target} m/s`);
      assertEquals(after.state, "locomotion", `grounded at ${target} m/s`);

      // Weights equal blend1dWeights of the measured speed (idle 0, walk 2, run 5).
      blend1dWeights(at, speed, weights);
      POINTS.forEach((point, i) => {
        assertAlmostEquals(after.rows.get(point.clip)?.weight ?? 0, weights[i], 1e-12, point.clip);
      });

      // The phase advances by Σ wᵢ · rᵢ / durationᵢ per second (nativeSpeed rates).
      let rate = 0;
      POINTS.forEach((point, i) => {
        rate += weights[i] * blendPointRate(speed, point.nativeSpeed) / durations[i];
      });
      const advance = (after.phase - before.phase + 1) % 1;
      assertAlmostEquals(advance, fixedDelta * rate, 1e-9, `phase advance at ${target} m/s`);

      // Every active clip sits at the same normalized time (walk and run stay on the same foot).
      POINTS.forEach((point, i) => {
        const row = after.rows.get(point.clip);
        if (row !== undefined) assertAlmostEquals(row.time / durations[i], after.phase, 1e-9);
      });
    }
    const rows = locomotionRows(game, player).rows;
    assertEquals([...rows.keys()], ["run"], "full speed plays only the run clip");
  } finally {
    game.stop();
  }
});

Deno.test("Digit8 switches from a code Level to level.assets-demo by Asset ID", async () => {
  const game = createGame({
    headless: true,
    project: sandboxProject,
    levels: sandboxLevels,
    level: sandboxLevels.hello,
  });
  try {
    await game.start();
    await game.loadAutomation();
    const level = game.world.resource("level");
    assertEquals(level.current, "hello");
    game.input.press("levelAssetsDemo", { ticks: 1 });
    await game.stepAsync(2);
    assertEquals([level.current, level.currentId], ["assetsDemo", LEVEL_ID]);
    const spawn = game.world.get(byUid(game, "spawn-default"))!.transform!.position;
    assertAlmostEquals(game.world.get(byUid(game, "player"))!.transform!.position.x, spawn.x, 1e-3);
  } finally {
    game.stop();
  }
});
