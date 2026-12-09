/**
 * The layout of the Art Review sheet (M21 contract §17.3): one row per subject, one column per
 * Quality, a header strip with the column names, and a label strip under every cell naming its
 * subject and Quality. Subjects that do not vary by Quality (the default Screens, the editor) put
 * their one cell in the first column. Pure: rectangles only, no pixels (`sheet_image.ts` draws).
 *
 * @module
 */

import { textHeight } from "./bitmap_font.ts";

/** Font scale of every label on the sheet. */
export const SHEET_LABEL_SCALE = 2;
/** Space around the sheet and between cells, px. */
export const SHEET_GAP_PX = 8;
/** Height of the label strip under each cell and of the header strip, px. */
export const LABEL_STRIP_PX = textHeight(SHEET_LABEL_SCALE) + 8;

/** One planned cell: which subject at which Quality, in which column. */
export interface SheetCellPlan {
  readonly subject: string;
  /** Quality name, or a label for a subject that does not vary by Quality ("title"). */
  readonly quality: string;
  /** 0-based column. */
  readonly column: number;
}

/** What the sheet shows: column names and the rows of cells. */
export interface SheetPlan {
  /** Column header texts (the Qualities). */
  readonly columns: readonly string[];
  /** One row per subject, in order. */
  readonly rows: readonly { readonly subject: string; readonly cells: readonly SheetCellPlan[] }[];
}

/** A text and where its top-left goes. */
export interface PlacedText {
  readonly text: string;
  readonly x: number;
  readonly y: number;
}

/** A cell's image rectangle and its label. */
export interface SheetCellRect extends SheetCellPlan {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The label strip under the image ("subject quality"). */
  readonly label: PlacedText;
  /** Top of the label strip. */
  readonly labelY: number;
}

/** The whole sheet. */
export interface SheetLayout {
  readonly width: number;
  readonly height: number;
  readonly cellWidth: number;
  readonly cellHeight: number;
  readonly header: readonly PlacedText[];
  readonly cells: readonly SheetCellRect[];
}

/** The label of a cell: its subject and Quality. */
export function cellLabel(cell: SheetCellPlan): string {
  return `${cell.subject} ${cell.quality}`;
}

/**
 * Lays out `plan` with cells of `cellWidth × cellHeight`: the header strip on top, then one row per
 * subject (image plus label strip), {@link SHEET_GAP_PX} between and around everything. Throws on
 * a cell outside the columns, two cells in one place, or a non-positive cell size.
 */
export function layoutSheet(plan: SheetPlan, cellWidth: number, cellHeight: number): SheetLayout {
  if (!(cellWidth > 0 && cellHeight > 0)) {
    throw new Error(`cell size must be positive, got ${cellWidth} x ${cellHeight}`);
  }
  const columns = Math.max(1, plan.columns.length);
  const columnX = (column: number) => SHEET_GAP_PX + column * (cellWidth + SHEET_GAP_PX);
  const rowHeight = cellHeight + LABEL_STRIP_PX + SHEET_GAP_PX;
  const top = SHEET_GAP_PX + LABEL_STRIP_PX;
  const header = plan.columns.map((text, column) => ({
    text,
    x: columnX(column),
    y: SHEET_GAP_PX + 4,
  }));
  const cells: SheetCellRect[] = [];
  for (const [rowIndex, row] of plan.rows.entries()) {
    const taken = new Set<number>();
    for (const cell of row.cells) {
      if (!Number.isInteger(cell.column) || cell.column < 0 || cell.column >= columns) {
        throw new Error(`${cellLabel(cell)}: column ${cell.column} is outside 0..${columns - 1}`);
      }
      if (taken.has(cell.column)) {
        throw new Error(`${cellLabel(cell)}: column ${cell.column} taken`);
      }
      taken.add(cell.column);
      const x = columnX(cell.column);
      const y = top + rowIndex * rowHeight;
      const labelY = y + cellHeight;
      cells.push({
        ...cell,
        x,
        y,
        width: cellWidth,
        height: cellHeight,
        labelY,
        label: { text: cellLabel(cell), x: x + 4, y: labelY + 4 },
      });
    }
  }
  return {
    width: columnX(columns),
    height: top + plan.rows.length * rowHeight,
    cellWidth,
    cellHeight,
    header,
    cells,
  };
}
