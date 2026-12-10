/**
 * The Kit brush's Editor Commands (EDT-09, M11 contract §13.1, ADR 0080): a mergeable
 * `setKitCellsCommand` that adds and removes cells of one `kitGrid` Component, and the entry that
 * creates a new Kit Grid Entity in the first stroke. Inside a gesture consecutive cell edits of one
 * grid merge into one entry, so a brush stroke is one undo step.
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import type { World } from "@toyart/core";
import { validateKitCells } from "@toyart/procgen/generators";
import type { EntityDocument } from "@toyart/world";
import type { EditorCommand, MergeableCommand } from "../commands/command.ts";
import { requireEntity } from "../commands/field_commands.ts";
import { editCells, type KitCell, type KitPlane } from "./kit_cells.ts";
import type { KitCellKey } from "@toyart/procgen";

/** One batch of cell edits: cells painted and cells erased. */
interface CellEdit {
  readonly added: readonly KitCell[];
  readonly removed: readonly KitCellKey[];
}

/** The `kitGrid` data of a live Entity as a mutable record; throws when it has none. */
function gridOf(world: World, uid: string): { cells: KitCell[] } {
  const entity = requireEntity(world, uid);
  const grid = (entity as unknown as { kitGrid?: { cells: KitCell[] } }).kitGrid;
  if (grid === undefined) throw new Error(`Entity "${uid}" has no "kitGrid" Component.`);
  return grid;
}

/** Adds and removes cells of `uid`'s Kit Grid; merges with later edits of the same grid. */
class SetKitCellsCommand implements MergeableCommand {
  readonly label = commandLabels.paintKitPieces();
  readonly mergeKey: string;
  readonly #edits: CellEdit[];
  /** The cells before the first `do` (captured at `do` time, E5). */
  #previous: KitCell[] | null = null;

  constructor(readonly uid: string, edit: CellEdit) {
    this.mergeKey = `kitCells:${uid}`;
    this.#edits = [copyEdit(edit)];
  }

  do(world: World): void {
    const grid = gridOf(world, this.uid);
    let cells: KitCell[] = grid.cells;
    for (const edit of this.#edits) cells = editCells(cells, edit.added, edit.removed);
    validateKitCells(this.uid, cells);
    this.#previous = grid.cells.map((cell) => ({ ...cell }));
    grid.cells = cells;
  }

  undo(world: World): void {
    if (this.#previous === null) return;
    gridOf(world, this.uid).cells = this.#previous.map((cell) => ({ ...cell }));
  }

  absorb(next: MergeableCommand): void {
    if (next instanceof SetKitCellsCommand) this.#edits.push(...next.#edits);
  }
}

/** A copy of an edit that keeps only the cell fields. */
function copyEdit(edit: CellEdit): CellEdit {
  return {
    added: edit.added.map((cell) => ({
      x: cell.x,
      y: cell.y,
      z: cell.z,
      piece: cell.piece,
      rotation: cell.rotation,
    })),
    removed: edit.removed.map((cell) => ({ x: cell.x, y: cell.y, z: cell.z })),
  };
}

/**
 * Paints `added` over and erases `removed` from the `kitGrid` of the Entity with Stable ID `uid`,
 * keeping `cells` sorted by (y, z, x) and unique (TAE7913 when the result is invalid). Undo restores
 * the previous cells. Consecutive edits of one grid inside a gesture merge into one entry.
 */
export function setKitCellsCommand(
  uid: string,
  added: readonly KitCell[],
  removed: readonly KitCellKey[],
): EditorCommand {
  return new SetKitCellsCommand(uid, { added, removed });
}

/** What a new Kit Grid Entity holds. */
export interface NewKitGrid {
  readonly uid: string;
  readonly kit: string;
  readonly plane: KitPlane;
  readonly cellSize: number;
  readonly layerHeight: number;
  /** z of the Entity: 0 for `xz`, the depth layer's z for `xy`. */
  readonly depth: number;
}

/** The Level entry of a new, empty Kit Grid Entity (at the origin, or at the layer depth). */
export function kitGridEntry(grid: NewKitGrid): EntityDocument {
  return {
    id: grid.uid,
    transform: { position: { x: 0, y: 0, z: grid.plane === "xy" ? grid.depth : 0 } },
    kitGrid: {
      kit: grid.kit,
      plane: grid.plane,
      cellSize: grid.cellSize,
      layerHeight: grid.layerHeight,
      seed: 0,
      cells: [],
    },
  } as unknown as EntityDocument;
}
