import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { createSimulation } from "@toyart/core";
import { createStylePlugin } from "@toyart/style";
import { encodeGrassDensity } from "@toyart/procgen";
import type { CameraPhysics } from "../../render_plugin.ts";
import { createRenderPlugin } from "../../render_plugin.ts";
import { GrassFieldSources } from "./grass_field_sources.ts";
import { GRASS_HEIGHT_SAMPLES } from "./grass_heights.ts";

/** Ground sloping 0.1 m per m along x; counts casts. */
function slopedGround() {
  const physics = {
    casts: 0,
    groundBelow(origin: { x: number }) {
      physics.casts++;
      return 0.1 * origin.x;
    },
  };
  return physics;
}

function setup(physics?: ReturnType<typeof slopedGround>) {
  const simulation = createSimulation({
    plugins: [createStylePlugin({ style: "diorama" }), createRenderPlugin({ mode: "headless" })],
  });
  const world = simulation.world;
  const sources = new GrassFieldSources(world, physics as unknown as CameraPhysics | undefined);
  sources.start();
  return { world, sources };
}

Deno.test("GrassFieldSources: an authored field becomes a source with tiles and ground heights", () => {
  const physics = slopedGround();
  const { world, sources } = setup(physics);
  world.spawn({
    transform: { position: { x: 10, y: 1, z: 0 } },
    grassField: { size: { x: 16, y: 8 } },
  });
  world.flush();
  sources.update();
  assertEquals(sources.list.length, 1);
  const source = sources.list[0];
  assertEquals([source.tiles.tilesX, source.tiles.tilesZ, source.tiles.minX], [2, 1, 2]);
  assertEquals(physics.casts, GRASS_HEIGHT_SAMPLES ** 2 + GRASS_HEIGHT_SAMPLES);
  // The −X edge is at x = 2: ground 0.2, relative to the field's y = 1.
  assertAlmostEquals(source.heights[0], -0.8, 1e-5);
  assertAlmostEquals(source.heights[GRASS_HEIGHT_SAMPLES - 1], 0.8, 1e-5);
  assertEquals(source.params.colorSlot, "felt-grass");
});

Deno.test("GrassFieldSources: a density edit rebuilds the source; a wrong-sized grid is ignored (TAE2025)", () => {
  const { world, sources } = setup();
  const entity = world.spawn({
    transform: { position: { x: 0, y: 0, z: 0 } },
    grassField: { size: { x: 4, y: 4 } },
  });
  world.flush();
  sources.update();
  const first = sources.list[0];
  const version = sources.version;
  sources.update();
  assertEquals(sources.version, version, "nothing changed: no rebuild");
  const field = entity.grassField!;
  field.density.data = encodeGrassDensity(new Uint8Array(64)); // 8 × 8 cells, all empty
  sources.update();
  assert(sources.list[0] !== first);
  assertEquals(sources.list[0].tiles.coverage[0], 0);
  const errors = captureErrors(() => {
    field.density.data = encodeGrassDensity(new Uint8Array(10));
    sources.update();
  });
  assertEquals(sources.list.length, 0);
  assert(errors.some((line) => line.includes("TAE2025")), errors.join("\n"));
  world.despawn(entity);
  world.flush();
  sources.update();
  assertEquals(sources.list.length, 0);
});

function captureErrors(run: () => void): string[] {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => lines.push(args.map(String).join(" "));
  try {
    run();
  } finally {
    console.error = original;
  }
  return lines;
}

Deno.test("GrassFieldSources: settleHeights refreshes every row at once, not one per Frame (M21 §16)", () => {
  let groundY = 0;
  const physics = {
    casts: 0,
    groundBelow() {
      physics.casts++;
      return groundY;
    },
  };
  const { world, sources } = setup(physics as unknown as ReturnType<typeof slopedGround>);
  world.spawn({
    transform: { position: { x: 0, y: 0, z: 0 } },
    grassField: { size: { x: 8, y: 8 } },
  });
  world.flush();
  sources.update();
  const source = sources.list[0];
  // A ground collider arrives after the field: one Frame refreshes one row only.
  groundY = 0.5;
  sources.update();
  assertEquals(source.heights.filter((height) => height === 0.5).length, GRASS_HEIGHT_SAMPLES);
  const version = source.heightsVersion;
  const casts = physics.casts;
  sources.settleHeights();
  assertEquals(physics.casts - casts, GRASS_HEIGHT_SAMPLES ** 2);
  assert(source.heights.every((height) => height === 0.5), "every row refreshed");
  assert(source.heightsVersion > version, "the heights upload again");
});

Deno.test("GrassFieldSources: height rows are pending until each was refreshed once (M24 grass-heights)", () => {
  const { world, sources } = setup(slopedGround());
  world.spawn({
    transform: { position: { x: 0, y: 0, z: 0 } },
    grassField: { size: { x: 8, y: 8 } },
  });
  world.flush();
  assertEquals(sources.pendingHeightRows, GRASS_HEIGHT_SAMPLES, "a new field waits for its rows");
  sources.update(); // builds the field and refreshes one row
  assertEquals(sources.pendingHeightRows, GRASS_HEIGHT_SAMPLES - 1);
  assertEquals(sources.completedHeightRows, 1);
  for (let frame = 0; frame < GRASS_HEIGHT_SAMPLES + 5; frame++) sources.update();
  assertEquals(sources.pendingHeightRows, 0, "the first refresh cycle is done");
  assertEquals(sources.completedHeightRows, GRASS_HEIGHT_SAMPLES);

  world.spawn({
    transform: { position: { x: 20, y: 0, z: 0 } },
    grassField: { size: { x: 8, y: 8 } },
  });
  world.flush();
  sources.update();
  assert(sources.pendingHeightRows > 0);
  sources.settleHeights(); // the queue's whenIdle drains this way
  assertEquals(sources.pendingHeightRows, 0);
});

Deno.test("GrassFieldSources: without physics no height row is ever pending", () => {
  const { world, sources } = setup();
  world.spawn({ transform: {}, grassField: { size: { x: 8, y: 8 } } });
  world.flush();
  sources.update();
  assertEquals([sources.pendingHeightRows, sources.completedHeightRows], [0, 0]);
});
