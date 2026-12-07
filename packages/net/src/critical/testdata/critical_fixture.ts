/**
 * The Critical Data fixture (M12 contract §11.2, QA-06): one `CriticalData` message with all three
 * built-in payloads, built from fixed inputs with the test encoders. `critical-data.json` next to
 * this file holds its MessagePack bytes and the decoded values; the TS test
 * (`critical_fixture_test.ts`) checks both, the C# `CriticalDataFixtureTests` decodes the same
 * bytes with the server's generated codecs.
 *
 * Regenerate the JSON after a deliberate change:
 * `deno run --allow-write packages/net/src/critical/testdata/critical_fixture.ts`.
 *
 * @module
 */

import { LAYOUT_CELL } from "@toyart/core";
import { encodeMessage } from "../../generated/protocol_codec.g.ts";
import type { CriticalData } from "../../generated/protocol.g.ts";
import {
  criticalOutput,
  encodeLayoutData,
  encodePlacementData,
  encodeTerrainData,
} from "../critical_encode.ts";

/** The fixture message. */
export function criticalFixtureMessage(): CriticalData {
  const { empty, floor, wall, door } = LAYOUT_CELL;
  return {
    worldId: "level.critical-yard",
    level: "level.critical-yard",
    chunkX: -1,
    chunkZ: 2,
    revision: 3,
    recipe: "yard.sample",
    outputs: [
      criticalOutput(
        "terrain",
        "terrain",
        200,
        encodeTerrainData({
          samples: 3,
          heights: [0, 0.5, 1, 0.25, 0.75, 1.25, -0.5, 0, 2],
          materials: [0, 0, 1, 0, 1, 1, 2, 2, 1],
          materialNames: ["grass", "soil", "sand"],
        }),
        { seed: 1234567890 },
      ),
      criticalOutput(
        "layout",
        "layout",
        201,
        encodeLayoutData({
          cellSize: 4,
          columns: 3,
          rows: 2,
          origin: { x: 8, z: 16 },
          floorY: 0.25,
          wallHeight: 2.5,
          cells: [wall, door, wall, floor, floor, empty],
          rooms: [{ id: 0, x: 0, z: 1, width: 2, depth: 1, kind: "start" }],
          floorKit: "kit.wood-floor",
          wallKit: "kit.stone-wall",
        }),
        { seed: 42 },
      ),
      criticalOutput(
        "placements",
        "placements",
        202,
        encodePlacementData([
          {
            type: "spawnPoint",
            position: { x: 10, y: 0.5, z: 20 },
            yaw: Math.PI / 2,
            variantSeed: 7,
          },
          {
            type: "tree",
            recipe: "tree.round-oak",
            position: { x: 32.5, y: 1.25, z: 40.125 },
            yaw: Math.PI,
            variantSeed: 99,
            proxy: { kind: "capsule", radius: 0.4, height: 3 },
            loot: "",
          },
          {
            type: "chest",
            position: { x: 5, y: 0, z: 5 },
            proxy: { kind: "box", size: { x: 1, y: 0.75, z: 0.5 } },
            loot: "loot.chest-small",
          },
        ]),
        { generatorVersion: 2, seed: 4000000000 },
      ),
    ],
  };
}

/** Lowercase hex with single spaces. */
export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(" ");
}

/** The fixture file's content (the decoded values are written by hand into `expected`). */
export function criticalFixtureFile(expected: unknown): string {
  const message = encodeMessage({ type: "CriticalData", data: criticalFixtureMessage() });
  return JSON.stringify({ msgpack: toHex(message), expected }, null, 2) + "\n";
}

if (import.meta.main) {
  const url = new URL("./critical-data.json", import.meta.url);
  const current = JSON.parse(await Deno.readTextFile(url));
  await Deno.writeTextFile(url, criticalFixtureFile(current.expected));
}
