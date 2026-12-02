import { assert, assertEquals, assertThrows } from "@std/assert";
import { isToyArtError } from "@toyart/core";
import { sortKitCells, validateKitCells } from "./kit_cells.ts";

Deno.test("sortKitCells orders by (y, z, x) and drops duplicates", () => {
  const sorted = sortKitCells([
    { x: 1, y: 0, z: 0, piece: "a" },
    { x: 0, y: 1, z: -5, piece: "b" },
    { x: 0, y: 0, z: 0, piece: "c" },
    { x: 1, y: 0, z: 0, piece: "duplicate" },
  ]);
  assertEquals(sorted.map((cell) => cell.piece), ["c", "a", "b"]);
});

Deno.test("validateKitCells accepts sorted unique cells", () => {
  validateKitCells("kit-hedge", [{ x: -4096, y: 0, z: 0 }, { x: 4095, y: 0, z: 0 }]);
});

Deno.test("validateKitCells lists duplicates, range and order problems in TAE7913", () => {
  const error = assertThrows(() =>
    validateKitCells("kit-hedge", [
      { x: 0, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
      { x: 5000, y: 0, z: 0 },
      { x: 0, y: 0, z: -1 },
    ])
  );
  assert(isToyArtError(error) && error.code === "TAE7913");
  assertEquals(error.problems.length, 3);
  assert(error.message.includes("kit-hedge"));
});
