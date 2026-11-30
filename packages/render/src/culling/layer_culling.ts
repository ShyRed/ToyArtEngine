/**
 * Per-layer distance culling (REN-20). Pure.
 *
 * @module
 */

/** REN-20 distances in meters from the camera position. */
export const LAYER_CULL_DISTANCE: {
  readonly props: 150;
  readonly decor: 60;
  /** Infinity. */
  readonly editor: number;
  /** Infinity. */
  readonly debug: number;
} = Object.freeze({
  props: 150,
  decor: 60,
  editor: Infinity,
  debug: Infinity,
});

/**
 * editor/debug layers are visible only when `showDebugLayers` (debug overlay on); others by
 * distance. Since M08 (§8.1) `showEditorLayer` shows the editor layer on its own (while a View
 * Override is set); it defaults to `showDebugLayers`.
 */
export function isLayerVisible(
  layer: "props" | "decor" | "editor" | "debug",
  distance: number,
  showDebugLayers: boolean,
  showEditorLayer: boolean = showDebugLayers,
): boolean {
  if (layer === "editor") return showEditorLayer || showDebugLayers;
  if (layer === "debug") return showDebugLayers;
  // NaN compares false, so an unknown distance hides the object instead of drawing it everywhere.
  return distance <= LAYER_CULL_DISTANCE[layer];
}
