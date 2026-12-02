/**
 * Kit Grid cell helpers (PROC-06; M11 contract §9.5): the canonical cell order and the TAE7913
 * checks shared by render, the engine and the editor.
 *
 * @module
 */

import type { ValidationProblem } from "@toyart/core";
import { procgenErrors } from "../procgen_errors.ts";
import { cellId, type KitCellKey } from "./auto_tile.ts";
import { KIT_CELL_MAX, KIT_CELL_MIN, KIT_GRID_MAX_CELLS } from "./kit_grid_component.ts";

/** Orders cells by (y, z, x): the order a `kitGrid` stores them in. */
export function compareKitCells(a: KitCellKey, b: KitCellKey): number {
  return a.y - b.y || a.z - b.z || a.x - b.x;
}

/** A copy sorted by (y, z, x) with later duplicates of the same cell dropped. */
export function sortKitCells<C extends KitCellKey>(cells: readonly C[]): C[] {
  const seen = new Set<string>();
  const unique: C[] = [];
  for (const cell of cells) {
    const id = cellId(cell.x, cell.y, cell.z);
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(cell);
  }
  return unique.sort(compareKitCells);
}

/**
 * Throws TAE7913 listing every problem: a duplicate cell, a coordinate that is not an integer in
 * [-4096, 4095], cells out of (y, z, x) order, or more than 65536 cells. `entity` names the grid in
 * the message.
 */
export function validateKitCells(entity: string, cells: readonly KitCellKey[]): void {
  const problems: ValidationProblem[] = [];
  if (cells.length > KIT_GRID_MAX_CELLS) {
    problems.push({
      path: "cells",
      message: `${cells.length} cells, at most ${KIT_GRID_MAX_CELLS}`,
    });
  }
  const seen = new Set<string>();
  cells.forEach((cell, index) => {
    const path = `cells/${index}`;
    for (const axis of ["x", "y", "z"] as const) {
      const value = cell[axis];
      if (!Number.isInteger(value) || value < KIT_CELL_MIN || value > KIT_CELL_MAX) {
        problems.push({ path: `${path}/${axis}`, message: `${value} is outside -4096..4095` });
      }
    }
    const id = cellId(cell.x, cell.y, cell.z);
    if (seen.has(id)) problems.push({ path, message: `duplicate cell ${id}` });
    seen.add(id);
    if (index > 0 && compareKitCells(cells[index - 1], cell) > 0) {
      problems.push({ path, message: "cells are not sorted by (y, z, x)" });
    }
  });
  if (problems.length === 0) return;
  const reason = problems.slice(0, 5).map((p) => `${p.path}: ${p.message}`).join("; ");
  throw procgenErrors.invalidKitGrid({ entity, reason }, problems);
}
