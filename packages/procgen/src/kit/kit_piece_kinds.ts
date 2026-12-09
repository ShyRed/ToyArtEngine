/**
 * Kit Piece kinds, tiling modes and side bits (PROC-06; M11 contract §9.1).
 *
 * @module
 */

/**
 * Every Kit Piece kind the `kitPiece` Generator builds; `kitPiece@2` added the two ledges (M21
 * §14.1), which tile as area pieces.
 */
export const KIT_PIECE_KINDS = [
  "floor",
  "wall",
  "corner",
  "ramp",
  "stair",
  "roof",
  "fence",
  "path",
  "scallopedLedge",
  "roundedStoneLedge",
] as const;

/** One Kit Piece kind. */
export type KitPieceKind = typeof KIT_PIECE_KINDS[number];

/**
 * How a Kit Set auto-tiles: `area` (floors, paths: set side bits are present neighbours), `line`
 * (walls, fences: set side bits are connections) or `none` (rotated by hand).
 */
export const KIT_TILINGS = ["area", "line", "none"] as const;

/** One tiling mode. */
export type KitTiling = typeof KIT_TILINGS[number];

/** Side bit for north (−Z in xz, +Y in xy). */
export const SIDE_NORTH = 1;
/** Side bit for east (+X). */
export const SIDE_EAST = 2;
/** Side bit for south (+Z in xz, −Y in xy). */
export const SIDE_SOUTH = 4;
/** Side bit for west (−X). */
export const SIDE_WEST = 8;
