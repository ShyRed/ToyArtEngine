/**
 * The grass brush's Editor Commands (REN-38; M21 contract §12.4): a mergeable
 * `paintGrassCommand` that paints or erases a `grassField`'s density grid with round dabs, and the
 * Level entry of a new field covering the brush area. Inside a gesture consecutive dabs on one
 * field merge into one entry, so a brush stroke is one undo step; the result is saved with the
 * Level like any Component edit.
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import type { World } from "@toyart/core";
import {
  decodeGrassDensity,
  encodeGrassDensity,
  grassGridSize,
  paintDensity,
} from "@toyart/procgen";
import type { EntityDocument } from "@toyart/world";
import type { EditorCommand, MergeableCommand } from "../commands/command.ts";
import { requireEntity } from "../commands/field_commands.ts";

/** One brush application in field-local metres (from the field's centre). */
export interface GrassDab {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** −1 (erase) … 1 (paint). */
  readonly strength: number;
}

/** The `grassField` data the brush edits. */
interface FieldData {
  size: { x: number; y: number };
  density: { cellM: number; data: string };
}

/** The `grassField` data of a live Entity; throws when it has none. */
function fieldOf(world: World, uid: string): FieldData {
  const entity = requireEntity(world, uid);
  const field = (entity as unknown as { grassField?: FieldData }).grassField;
  if (field === undefined) throw new Error(`Entity "${uid}" has no "grassField" Component.`);
  return field;
}

/**
 * `data` with `dabs` painted in order. A grid that does not decode (TAE2025) is painted from an
 * empty one of the field's size, so the brush repairs it.
 */
export function paintedDensity(field: FieldData, dabs: readonly GrassDab[]): string {
  const decoded = decodeGrassDensity(field);
  const { columns, rows } = grassGridSize(field.size, field.density.cellM);
  const grid = decoded.ok
    ? { ...decoded.grid, cells: decoded.grid.cells.slice() }
    : { columns, rows, cellM: field.density.cellM, cells: new Uint8Array(columns * rows) };
  for (const dab of dabs) paintDensity(grid, dab, dab.radius, dab.strength, grid.cells);
  return encodeGrassDensity(grid.cells);
}

/** Paints `uid`'s density grid; merges with later dabs on the same field. */
class PaintGrassCommand implements MergeableCommand {
  readonly label: string;
  readonly mergeKey: string;
  readonly #dabs: GrassDab[];
  /** The density before the first `do` (captured at `do` time, E5). */
  #previous: string | null = null;

  constructor(readonly uid: string, dabs: readonly GrassDab[]) {
    this.mergeKey = `grassDensity:${uid}`;
    this.#dabs = dabs.map((dab) => ({ ...dab }));
    this.label = commandLabels.paintGrass(dabs.every((dab) => dab.strength < 0));
  }

  do(world: World): void {
    const field = fieldOf(world, this.uid);
    this.#previous = field.density.data;
    field.density.data = paintedDensity(field, this.#dabs);
  }

  undo(world: World): void {
    if (this.#previous === null) return;
    fieldOf(world, this.uid).density.data = this.#previous;
  }

  absorb(next: MergeableCommand): void {
    if (next instanceof PaintGrassCommand) this.#dabs.push(...next.#dabs);
  }
}

/**
 * Paints (`strength` > 0) or erases (`strength` < 0) the density grid of the `grassField` of the
 * Entity with Stable ID `uid` with round `dabs` (field-local, metres from the field's centre).
 * Undo restores the previous grid; consecutive dabs on one field inside a gesture merge.
 */
export function paintGrassCommand(uid: string, dabs: readonly GrassDab[]): EditorCommand {
  return new PaintGrassCommand(uid, dabs);
}

/** Cell edge of a new field, m (the `grassField` default). */
const NEW_FIELD_CELL_M = 0.5;

/**
 * The Level entry of a new Grass Field centred on `center` (world x, y, z) whose square side
 * covers a brush of `radius` (rounded up to whole metres, at least 2 m). It starts empty, so the
 * stroke that created it paints only where the brush went.
 */
export function grassFieldEntry(
  uid: string,
  center: { readonly x: number; readonly y: number; readonly z: number },
  radius: number,
): EntityDocument {
  const side = Math.max(2, Math.ceil(2 * radius));
  const size = { x: side, y: side };
  const { columns, rows } = grassGridSize(size, NEW_FIELD_CELL_M);
  return {
    id: uid,
    transform: { position: { x: center.x, y: center.y, z: center.z } },
    grassField: {
      size,
      density: {
        cellM: NEW_FIELD_CELL_M,
        data: encodeGrassDensity(new Uint8Array(columns * rows)),
      },
    },
  } as unknown as EntityDocument;
}
