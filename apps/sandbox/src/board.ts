/**
 * The board's size, shared by the Level geometry (`hello_level.ts`) and the movement bounds
 * (`systems.ts`), so resizing the board moves both.
 *
 * @module
 */

/** The felt board's size on X and Z, in meters (the ground box of Level "hello"). */
export const BOARD_SIZE = { x: 20, z: 14 } as const;

/** How far the toy's center stays inside the board's edge, in meters. */
export const BOARD_MARGIN = 0.5;

/** The largest |x| the toy's center may reach, in meters. */
export const BOARD_LIMIT_X = BOARD_SIZE.x / 2 - BOARD_MARGIN;

/** The largest |z| the toy's center may reach, in meters. */
export const BOARD_LIMIT_Z = BOARD_SIZE.z / 2 - BOARD_MARGIN;
