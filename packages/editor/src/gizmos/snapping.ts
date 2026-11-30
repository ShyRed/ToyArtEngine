/**
 * Snapping steps and gizmo look (EDT-04, M08 §7). TUNED values, one constant each.
 *
 * @module
 */

/** Move snaps the resulting position on the dragged axes to this grid (metres). */
export const MOVE_SNAP_M = 0.25;
/** Rotate snaps the drag angle to this step (degrees). */
export const ROTATE_SNAP_DEG = 15;
/** Scale snaps the factor to this step. */
export const SCALE_SNAP = 0.1;

/** Handle length of the gizmo in CSS px. */
export const GIZMO_HANDLE_PX = 72;
/** Segments of a projected rotation ring. */
export const GIZMO_RING_SEGMENTS = 48;

/** Axis colours: x, y, z. */
export const AXIS_COLORS = { x: "#E5484D", y: "#30A46C", z: "#3E63DD" } as const;
/** The editor accent (hovered handles, selection outline). */
export const EDITOR_ACCENT = "#FFB020";

/** Snapping is on unless Ctrl is held while dragging; `editorToggleSnap` flips the default. */
export function snapActive(snapByDefault: boolean, ctrlHeld: boolean): boolean {
  return ctrlHeld ? !snapByDefault : snapByDefault;
}
