/**
 * Impostor view mapping (REN-39; M21 contract §13): an Impostor atlas holds
 * {@link IMPOSTOR_GRID} × {@link IMPOSTOR_GRID} views of a species taken from directions on the
 * upper hemisphere, laid out hemi-octahedrally (the hemisphere folded onto a square rotated by
 * 45°, so every cell covers about the same solid angle). {@link impostorViews} maps a view
 * direction to the two cells a card blends; {@link impostorViewDirection} gives the direction the
 * baker renders a cell from. Pure, three-free and allocation-free; the card shader does the same
 * arithmetic.
 *
 * Directions point from the object to the viewer (y up); a direction below the horizon is
 * clamped onto it, since Impostors are only seen from above or level.
 *
 * @module
 */

/** Views per atlas row and column. */
export const IMPOSTOR_GRID = 8;

/** The two atlas cells a card blends, as `row * IMPOSTOR_GRID + column`, and the blend. */
export interface ImpostorViewPair {
  /** The nearest cell. */
  first: number;
  /** Its neighbour on the side the direction leans to (equals `first` at the grid edge). */
  second: number;
  /** Weight of `second`, 0 (only `first`) … 0.5 (half-way between them). */
  blend: number;
}

/** A direction (need not be normalised). */
export interface ImpostorDirection {
  x: number;
  y: number;
  z: number;
}

/**
 * Hemi-octahedral grid position of `direction` in `[0, IMPOSTOR_GRID]` per axis, written into
 * `out` as `x` (column) and `z` (row).
 */
function gridPosition(direction: Readonly<ImpostorDirection>, out: ImpostorDirection): void {
  const y = direction.y > 0 ? direction.y : 0;
  const sum = Math.abs(direction.x) + y + Math.abs(direction.z);
  const px = sum > 0 ? direction.x / sum : 0;
  const pz = sum > 0 ? direction.z / sum : 0;
  // Rotate the folded diamond |px| + |pz| ≤ 1 by 45° onto the square [-1, 1]².
  const u = px + pz;
  const v = px - pz;
  out.x = (u * 0.5 + 0.5) * IMPOSTOR_GRID;
  out.z = (v * 0.5 + 0.5) * IMPOSTOR_GRID;
}

const scratch: ImpostorDirection = { x: 0, y: 0, z: 0 };

function clampCell(value: number): number {
  return value < 0 ? 0 : value > IMPOSTOR_GRID - 1 ? IMPOSTOR_GRID - 1 : value;
}

/**
 * The two cells a card seen from `direction` blends, written into `out` (returned): the nearest
 * cell and its neighbour along the axis the direction is further from the cell centre on.
 */
export function impostorViews(
  direction: Readonly<ImpostorDirection>,
  out: ImpostorViewPair,
): ImpostorViewPair {
  gridPosition(direction, scratch);
  const gx = scratch.x - 0.5;
  const gz = scratch.z - 0.5;
  const column = clampCell(Math.round(gx));
  const row = clampCell(Math.round(gz));
  const offsetX = gx - column;
  const offsetZ = gz - row;
  let nextColumn = column;
  let nextRow = row;
  let blend: number;
  if (Math.abs(offsetX) >= Math.abs(offsetZ)) {
    nextColumn = clampCell(column + (offsetX >= 0 ? 1 : -1));
    blend = Math.abs(offsetX);
  } else {
    nextRow = clampCell(row + (offsetZ >= 0 ? 1 : -1));
    blend = Math.abs(offsetZ);
  }
  out.first = row * IMPOSTOR_GRID + column;
  out.second = nextRow * IMPOSTOR_GRID + nextColumn;
  out.blend = out.second === out.first ? 0 : Math.min(0.5, blend);
  return out;
}

/** The unit direction (object → camera) the baker renders `cell` from, written into `out`. */
export function impostorViewDirection(cell: number, out: ImpostorDirection): ImpostorDirection {
  const column = cell % IMPOSTOR_GRID;
  const row = (cell - column) / IMPOSTOR_GRID;
  const u = ((column + 0.5) / IMPOSTOR_GRID) * 2 - 1;
  const v = ((row + 0.5) / IMPOSTOR_GRID) * 2 - 1;
  const px = (u + v) / 2;
  const pz = (u - v) / 2;
  const y = Math.max(0, 1 - Math.abs(px) - Math.abs(pz));
  const length = Math.sqrt(px * px + y * y + pz * pz);
  out.x = px / length;
  out.y = y / length;
  out.z = pz / length;
  return out;
}
