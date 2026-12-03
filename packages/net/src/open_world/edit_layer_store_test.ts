/**
 * The client Edit Layer store (M13 §7.2): terrain deltas sum per sample and paint materials, Kit
 * Piece ops set and clear sorted cells, resets clear a layer, `editedTerrain` applies the edits
 * and caches per (terrain, layer version), and the Resource view follows its attached store.
 *
 * @module
 */

import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import type { TerrainField } from "@toyart/core";
import type { EditOp, KitPieceEdit } from "../generated/protocol.g.ts";
import { EditLayerStore, EditLayerView } from "./edit_layer_store.ts";

function op(seq: number, fields: Partial<EditOp>): EditOp {
  return {
    chunkX: 2,
    chunkZ: -1,
    seq,
    kind: "terrain",
    stableId: "",
    prefab: "",
    transform: null,
    components: [],
    terrain: null,
    kitPiece: null,
    ...fields,
  };
}

function kit(fields: Partial<KitPieceEdit>): KitPieceEdit {
  return {
    kit: "kit.blocks",
    cellSizeMm: 2000,
    layerHeightMm: 1000,
    x: 0,
    y: 0,
    z: 0,
    piece: "auto",
    rotation: 0,
    remove: false,
    ...fields,
  };
}

function flat(samples = 65): TerrainField {
  return {
    samples,
    heights: new Float32Array(samples * samples).fill(1),
    materials: new Uint8Array(samples * samples),
    materialNames: ["grass"],
  };
}

const KEY = { x: 2, z: -1 };

Deno.test("terrain ops sum millimetre deltas and paint; editedTerrain applies and caches", () => {
  const store = new EditLayerStore();
  const terrain = flat();
  assertEquals(store.editedTerrain(KEY, terrain), terrain, "no layer: the input");
  store.apply(op(1, {
    terrain: {
      samples: 65,
      heightIndices: [0, 66],
      heightDeltasMm: [500, -250],
      materialIndices: [],
      material: "",
    },
  }));
  store.apply(op(2, {
    terrain: {
      samples: 65,
      heightIndices: [66],
      heightDeltasMm: [1000],
      materialIndices: [66, 67],
      material: "sand",
    },
  }));
  const layer = store.get(KEY)!;
  assertEquals([layer.lastSeq, layer.opCount, layer.version], [2, 2, 2]);
  assertEquals([layer.heightDeltasMm![0], layer.heightDeltasMm![66]], [500, 750]);
  assertEquals([...layer.paintedMaterials], [[66, "sand"], [67, "sand"]]);
  const edited = store.editedTerrain(KEY, terrain);
  assertAlmostEquals(edited.heights[0], 1.5, 1e-6);
  assertAlmostEquals(edited.heights[66], 1.75, 1e-6);
  assertEquals(edited.heights[1], 1);
  assertEquals(edited.materialNames, ["grass", "sand"]);
  assertEquals([edited.materials[66], edited.materials[68]], [1, 0]);
  assertEquals(store.editedTerrain(KEY, terrain), edited, "cached");
  assertEquals(terrain.heights[0], 1, "the input is not changed");
  assertEquals(store.editedTerrain(KEY, flat(17)).samples, 17, "other resolutions pass through");
  store.apply(op(3, { kind: "place", stableId: "e-1" }));
  assert(store.editedTerrain(KEY, terrain) !== edited, "a new layer version recomputes");
});

Deno.test("Kit Piece ops set, replace and clear cells sorted by y, z, x", () => {
  const store = new EditLayerStore();
  store.apply(op(1, { kind: "kitPiece", kitPiece: kit({ x: 3, y: 1 }) }));
  store.apply(op(2, { kind: "kitPiece", kitPiece: kit({ x: 5, z: 0 }) }));
  store.apply(op(3, { kind: "kitPiece", kitPiece: kit({ x: 1, z: 2 }) }));
  store.apply(op(4, { kind: "kitPiece", kitPiece: kit({ x: 5, piece: "wall", rotation: 2 }) }));
  store.apply(op(5, { kind: "kitPiece", kitPiece: kit({ kit: "kit.fence", cellSizeMm: 1000 }) }));
  const cells = store.get(KEY)!.kitCells;
  assertEquals([...cells.keys()], ["kit.blocks|2000|1000", "kit.fence|1000|1000"]);
  assertEquals(
    cells.get("kit.blocks|2000|1000")!.map((cell) => [cell.x, cell.y, cell.z, cell.piece]),
    [[5, 0, 0, "wall"], [1, 0, 2, "auto"], [3, 1, 0, "auto"]],
  );
  store.apply(
    op(6, {
      kind: "kitPiece",
      kitPiece: kit({ kit: "kit.fence", cellSizeMm: 1000, remove: true }),
    }),
  );
  assertEquals(cells.has("kit.fence|1000|1000"), false);
  store.reset(KEY, 6);
  const reset = store.get(KEY)!;
  assertEquals([reset.lastSeq, reset.opCount, reset.compactedThrough, reset.kitCells.size], [
    0,
    0,
    6,
    0,
  ]);
});

Deno.test("the Resource view reads its attached store and is empty offline", () => {
  const view = new EditLayerView();
  const store = new EditLayerStore();
  store.apply(op(1, { kind: "kitPiece", kitPiece: kit({}) }));
  assertEquals(view.get(KEY), null);
  const before = view.version;
  view.attach(store);
  assert(view.version > before);
  assertEquals(view.get(KEY)?.lastSeq, 1);
  assertEquals(view.chunks().length, 1);
  view.attach(null);
  assertEquals(view.chunks(), []);
});
