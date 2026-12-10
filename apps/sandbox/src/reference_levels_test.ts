/**
 * Headless tests of the reference Levels (STY-13, M03 contract §13.1, §16.0 STY-13 row, §16.1
 * checklist automation): spawn and 30 Ticks without warnings, every family once in the sphere grid,
 * `referenceDiorama` only in `SHARED_PALETTE_SLOTS` and resolvable in both presets, every cutout
 * shape, bursts at Ticks 18 and 20 exactly once, bevels (checklist 2), lineup silhouettes ≥ 64 px at
 * 1080 p (checklist 3), idle spin and pulse data (checklist 6 and 9), the NPC's lightness against
 * the ground in both presets, and a stable full-world hash across two runs.
 *
 * @module
 */

import { assert, assertEquals, assertGreaterOrEqual } from "@std/assert";
import {
  captureLogs,
  createGame,
  definePlugin,
  defineSystem,
  dioramaPreset,
  type HeadlessGame,
  MATERIAL_FAMILIES,
  SHARED_PALETTE_SLOTS,
  storybookPreset,
  type Vec3,
} from "@toyart/engine";
import { hexToOklab } from "@toyart/style";
import { lineupBounds } from "./levels/reference/character_lineup.ts";
import { CUTOUT_ROW } from "./levels/reference/cutout_row.ts";
import { DIORAMA_LINEUP_Z } from "./levels/reference/reference_diorama.ts";
import { sandboxLevels } from "./levels/levels_by_name.ts";
import { sandboxInputOptions } from "./sandbox_input.ts";
import { sandboxPlugins } from "./sandbox_plugins.ts";

const REFERENCE_LEVELS = ["referenceDiorama", "referenceStorybook"] as const;

/** Records the Tick of every particleBurst (postTick reader). */
function burstRecorder(ticks: number[]) {
  return definePlugin({
    name: "burstRecorder",
    systems: {
      record: defineSystem({
        phase: "postTick",
        reads: ["particleBurst"],
        run(_world, { events }) {
          for (const burst of events.read("particleBurst")) ticks.push(burst.tick);
        },
      }),
    },
  });
}

async function startReference(name: string, extra = burstRecorder([])): Promise<HeadlessGame> {
  const game = createGame({
    headless: true,
    seed: 1,
    plugins: [...sandboxPlugins, extra],
    input: sandboxInputOptions,
    level: sandboxLevels[name],
  });
  await game.start();
  await game.loadAutomation();
  return game;
}

/** Every color a renderable Component of the World names. */
function colorsOf(game: HeadlessGame): string[] {
  const colors: string[] = [];
  for (const entity of game.world.entities) {
    if (entity.mesh !== undefined) colors.push(entity.mesh.color);
    if (entity.paperCutout !== undefined) colors.push(entity.paperCutout.color);
    if (entity.feltTufts !== undefined) colors.push(entity.feltTufts.color);
  }
  return colors;
}

for (const name of REFERENCE_LEVELS) {
  Deno.test(`${name}: spawns, runs 30 Ticks and logs no warning`, async () => {
    const logs = captureLogs();
    try {
      const game = await startReference(name);
      game.step(30);
      assertEquals(game.automation!.errors(), []);
      assertEquals(game.world.findByName("hero")?.readability?.role, "player");
      assertEquals(game.world.findByName("gear")?.readability?.role, "collectible");
      assertEquals(game.world.entities.some((e) => e.playerInput !== undefined), false);
      assertEquals(game.world.entities.some((e) => e.rigidBody !== undefined), false);
      game.stop();
      assertEquals(logs.records.filter((r) => r.level === "warn" || r.level === "error"), []);
    } finally {
      logs.dispose();
    }
  });

  Deno.test(`${name}: every Material Family appears exactly once among the spheres`, async () => {
    const game = await startReference(name);
    const spheres = game.world.entities.filter((e) => e.name?.value.startsWith("sphere-"));
    assertEquals(spheres.map((e) => e.mesh!.family).sort(), [...MATERIAL_FAMILIES].sort());
    for (const sphere of spheres) assertEquals(sphere.mesh!.size, { x: 0.8, y: 0.8, z: 0.8 });
    game.stop();
  });

  Deno.test(`${name}: every Paper Cutout shape is present, each with cutoutMotion`, async () => {
    const game = await startReference(name);
    const cutouts = game.world.entities.filter((e) => e.paperCutout !== undefined);
    const shapes = new Set(cutouts.map((e) => e.paperCutout!.shape));
    for (const entry of CUTOUT_ROW) assert(shapes.has(entry.shape), entry.shape);
    for (const cutout of cutouts) assert(cutout.cutoutMotion !== undefined, cutout.name?.value);
    game.stop();
  });

  Deno.test(`${name}: the sparkle bursts at Tick 18 and the puff at Tick 20, once each`, async () => {
    const ticks: number[] = [];
    const game = await startReference(name, burstRecorder(ticks));
    game.step(30);
    assertEquals(ticks, [18, 20]);
    game.step(30);
    assertEquals(ticks, [18, 20], "no repeat");
    game.stop();
  });

  Deno.test(`${name}: every rounded box and cylinder has a bevel of at least 4 % / 1 cm`, async () => {
    const game = await startReference(name);
    for (const entity of game.world.entities) {
      const mesh = entity.mesh;
      if (mesh === undefined) continue;
      assert(mesh.shape !== "box", `${entity.name?.value ?? entity.id} uses a sharp box`);
      if (mesh.shape !== "roundedBox" && mesh.shape !== "cylinder") continue;
      const smallest = Math.min(mesh.size.x, mesh.size.y, mesh.size.z);
      assertGreaterOrEqual(
        mesh.cornerRadius,
        Math.max(0.01, 0.04 * smallest) - 1e-9,
        `${entity.name?.value ?? entity.id}`,
      );
    }
    game.stop();
  });

  Deno.test(`${name}: the gear spins and bobs, the hazard pulses, every lineup toy has feel`, async () => {
    const game = await startReference(name);
    const gear = game.world.findByName("gear")!;
    assertEquals([gear.idleMotion?.spin, gear.idleMotion?.bob], [true, true]);
    assertEquals(game.world.findByName("hazard")?.idleMotion?.pulse, true);
    for (const toy of ["hero", "npc", "crate"]) {
      const entity = game.world.findByName(toy)!;
      assert(
        entity.squash !== undefined || entity.idleMotion !== undefined ||
          entity.jiggle !== undefined,
        `${toy} has a feel Component`,
      );
    }
    game.stop();
  });

  Deno.test(`${name}: a full-world hash (visual Components included) is equal across two runs`, async () => {
    const run = async () => {
      const game = await startReference(name);
      game.step(30);
      const components = [
        ...new Set(game.world.entities.flatMap((e) => Object.keys(e).filter((k) => k !== "id"))),
      ].sort();
      const hash = game.automation!.stateHash(components);
      game.stop();
      return { hash, components };
    };
    const first = await run();
    const second = await run();
    assert(first.components.includes("scheduledBurst") && first.components.includes("paperCutout"));
    assertEquals(first, second);
  });
}

Deno.test("referenceDiorama uses only SHARED_PALETTE_SLOTS, each resolvable in both presets", async () => {
  const game = await startReference("referenceDiorama");
  for (const color of colorsOf(game)) {
    assert(SHARED_PALETTE_SLOTS.includes(color), `${color} is not a shared slot`);
    assert(color in dioramaPreset.palette.slots, `${color} missing in Diorama`);
    assert(color in storybookPreset.palette.slots, `${color} missing in Storybook`);
  }
  game.stop();
});

Deno.test("referenceStorybook's colors all resolve in the Storybook palette", async () => {
  const game = await startReference("referenceStorybook");
  for (const color of colorsOf(game)) {
    assert(color in storybookPreset.palette.slots, `${color} missing in Storybook`);
  }
  game.stop();
});

/** Screen height in pixels of an axis-aligned box under the Diorama three-quarter camera. */
function projectedHeightPx(min: Vec3, max: Vec3, screenHeight: number): number {
  const camera = dioramaPreset.camera;
  const pitch = (camera.pitchDeg * Math.PI) / 180;
  const yaw = (camera.yawDeg * Math.PI) / 180;
  const target = { x: 0, y: camera.targetHeight, z: 0 }; // the camera Entity sits at the origin
  const eye = {
    x: target.x + Math.sin(yaw) * Math.cos(pitch) * camera.distance,
    y: target.y + Math.sin(pitch) * camera.distance,
    z: target.z + Math.cos(yaw) * Math.cos(pitch) * camera.distance,
  };
  const forward = normalize(sub(target, eye));
  const right = normalize(cross(forward, { x: 0, y: 1, z: 0 }));
  const up = cross(right, forward);
  const tanHalf = Math.tan((camera.fovDeg * Math.PI) / 360);
  let top = -Infinity;
  let bottom = Infinity;
  for (const x of [min.x, max.x]) {
    for (const y of [min.y, max.y]) {
      for (const z of [min.z, max.z]) {
        const d = sub({ x, y, z }, eye);
        const ndcY = dot(d, up) / (dot(d, forward) * tanHalf);
        top = Math.max(top, ndcY);
        bottom = Math.min(bottom, ndcY);
      }
    }
  }
  return ((top - bottom) / 2) * screenHeight;
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}
function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function normalize(a: Vec3): Vec3 {
  const length = Math.hypot(a.x, a.y, a.z);
  return { x: a.x / length, y: a.y / length, z: a.z / length };
}

Deno.test("every lineup toy is at least 64 px tall at the 1080 p reference (640 × 360 × 3)", () => {
  for (const toy of lineupBounds(0, DIORAMA_LINEUP_Z)) {
    const at360 = projectedHeightPx(toy.min, toy.max, 360);
    assertGreaterOrEqual(at360 * 3, 64, `${toy.toy}: ${(at360 * 3).toFixed(1)} px`);
  }
});

Deno.test("the NPC's main color is at least 0.15 OKLab L from felt-grass in both presets", () => {
  for (const preset of [dioramaPreset, storybookPreset]) {
    const slots = preset.palette.slots as Readonly<Record<string, `#${string}`>>;
    const npc = hexToOklab(slots["dark-wood"], [0, 0, 0])[0];
    const grass = hexToOklab(slots["felt-grass"], [0, 0, 0])[0];
    assertGreaterOrEqual(Math.abs(npc - grass), 0.15, `${preset.id}`);
  }
});

Deno.test("Digit5..Digit7 load referenceDiorama, referenceStorybook and platformerStorybook", async () => {
  const game = await startReference("referenceStorybook");
  const actions = [
    ["levelReferenceDiorama", "referenceDiorama", "topDown"],
    ["levelReferenceStorybook", "referenceStorybook", "sideScroller"],
    ["levelPlatformerStorybook", "platformerStorybook", "sideScroller"],
  ] as const;
  for (const [action, level, perspective] of actions) {
    game.input.press(action, { ticks: 1 });
    game.step(1);
    assertEquals(game.world.resource("level").current, level);
    assertEquals(game.world.resource("perspective").current, perspective);
  }
  assertEquals(sandboxInputOptions.actions?.levelReferenceDiorama, ["Digit5"]);
  assertEquals(sandboxInputOptions.actions?.levelReferenceStorybook, ["Digit6"]);
  assertEquals(sandboxInputOptions.actions?.levelPlatformerStorybook, ["Digit7"]);
  game.stop();
});
