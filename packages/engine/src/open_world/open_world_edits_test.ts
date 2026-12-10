/**
 * `game.openWorld.editKitPiece` / `editTerrain` (M13 §3.4, §8.6): metres become the wire's
 * millimetres and Chunk-local positions, results and Game errors become outcomes, offline rejects
 * with TAE8111; and `__toyart.openWorld` mirrors the facade with `withhold`.
 */

import { assertEquals, assertRejects } from "@std/assert";
import { type EntityId, ToyArtError } from "@toyart/core";
import { EditKitPiece, EditTerrain, GameActionError } from "@toyart/net";
import type { GameActions } from "../net/game_actions.ts";
import { kitPieceRequest, terrainRequest } from "./open_world_edits.ts";
import { useOpenWorldSources } from "./open_world_sources.ts";
import { openWorldTestGame } from "./test_support.ts";

Deno.test("edit inputs in metres become the wire's millimetres", () => {
  assertEquals(
    kitPieceRequest({ x: -3, z: 7 }, {
      kit: "kit.hedge",
      cellSize: 2,
      layerHeight: 0.5,
      x: 4,
      y: 1,
      z: 9,
    }),
    {
      chunkX: -3,
      chunkZ: 7,
      edit: {
        kit: "kit.hedge",
        cellSizeMm: 2000,
        layerHeightMm: 500,
        x: 4,
        y: 1,
        z: 9,
        piece: "auto",
        rotation: 0,
        remove: false,
      },
    },
  );
  assertEquals(
    terrainRequest({
      mode: "raise",
      center: { x: -10.25, y: 3, z: 130 },
      radius: 4,
      strength: 0.3,
    }),
    {
      mode: "raise",
      chunkX: -1,
      chunkZ: 2,
      xMm: 53_750,
      zMm: 2_000,
      radiusMm: 4_000,
      strengthMm: 300,
      targetMm: 0,
      material: "",
    },
  );
  const flatten = terrainRequest({
    mode: "flatten",
    center: { x: 1, y: 0, z: 1 },
    radius: 2,
    strength: 0.5,
    target: -1.5,
  });
  assertEquals([flatten.strengthMm, flatten.targetMm], [500, -1_500], "per mille and absolute mm");
  assertEquals(
    terrainRequest({
      mode: "paint",
      center: { x: 1, y: 0, z: 1 },
      radius: 2,
      strength: 0,
      material: "sand",
    })
      .material,
    "sand",
  );
});

Deno.test("edits go through game.actions; Game errors are outcomes, offline rejects", async () => {
  const { game, link } = await openWorldTestGame();
  try {
    const calls: [number, unknown][] = [];
    let fail = false;
    const actions = {
      call(action: { tag: number }, request: unknown) {
        calls.push([action.tag, request]);
        if (fail) {
          return Promise.reject(
            new GameActionError("EditTerrain", {
              code: "TAE8952",
              key: "engine.errors.editRateLimited",
              params: {},
            }),
          );
        }
        return Promise.resolve(
          action.tag === EditKitPiece.tag
            ? { op: { chunkX: 0, chunkZ: 0, seq: 5 } }
            : { ops: [{ chunkX: 0, chunkZ: 0, seq: 6 }] },
        );
      },
    } as unknown as GameActions;
    useOpenWorldSources(game.world, {
      link: () => link,
      actions: () => actions,
    });
    const placed = await game.openWorld.editKitPiece({ x: 0, z: 0 }, {
      kit: "kit.hedge",
      cellSize: 1,
      layerHeight: 0.5,
      x: 1,
      y: 0,
      z: 1,
    });
    assertEquals(placed, { ok: true, result: { chunkX: 0, chunkZ: 0, seq: 5 } });
    const sculpted = await game.openWorld.editTerrain({
      mode: "lower",
      center: { x: 5, y: 0, z: 5 },
      radius: 2,
      strength: 0.1,
    });
    assertEquals(sculpted, { ok: true, result: { ops: [{ chunkX: 0, chunkZ: 0, seq: 6 }] } });
    assertEquals(calls.map(([tag]) => tag), [EditKitPiece.tag, EditTerrain.tag]);
    fail = true;
    assertEquals(
      await game.openWorld.editTerrain({
        mode: "raise",
        center: { x: 5, y: 0, z: 5 },
        radius: 2,
        strength: 0.1,
      }),
      { ok: false, code: "TAE8952", key: "engine.errors.editRateLimited" },
    );

    useOpenWorldSources(game.world, { link: () => link, actions: () => null });
    const error = await assertRejects(
      () =>
        game.openWorld.editTerrain({
          mode: "raise",
          center: { x: 0, y: 0, z: 0 },
          radius: 1,
          strength: 1,
        }),
      ToyArtError,
    );
    assertEquals(error.code, "TAE8111");
  } finally {
    game.stop();
  }
});

Deno.test("__toyart.openWorld mirrors game.openWorld and withholds Chunks", async () => {
  const { game, link } = await openWorldTestGame();
  try {
    const automation = (await game.loadAutomation()).openWorld;
    game.step(1);
    assertEquals(automation.active, true);
    assertEquals(automation.center, { x: 0, z: 0 });
    assertEquals(automation.withhold({ x: 2, z: 3 }, true), true);
    assertEquals([...link.withheld], ["2,3"]);
    automation.withhold({ x: 2, z: 3 }, false);
    assertEquals(link.withheld.size, 0);
    assertEquals(automation.stats().recenters, 0);
    assertEquals(automation.focus, null);
    const seen: unknown[] = [];
    const stop = automation.onChunk((info) => seen.push(info));
    assertEquals(typeof stop, "function");
    stop();
    automation.focus = 7 as EntityId;
    assertEquals(game.openWorld.focus, 7);
    automation.focus = null;
    assertEquals(game.openWorld.focus, null);
  } finally {
    game.stop();
  }
});
