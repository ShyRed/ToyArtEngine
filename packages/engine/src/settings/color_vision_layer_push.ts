/**
 * Pushing a Colour Vision Layer (A11Y-02; M18 contract §13.2): the lazy half of the
 * `accessibility.colorVision` applier, loaded the first time a Player picks a mode other than
 * "off" (§2.3), so the layer data is not in the eager bundle. It registers the three
 * `colorVision.<mode>` layers in the World's style registry (idempotent) and pushes the mode's
 * layer into the accessibility band.
 *
 * @module
 */

import {
  type ActiveColorVisionMode,
  colorVisionLayerId,
  registerColorVisionLayers,
  type StyleLayer,
  type StyleState,
} from "@toyart/style";

/**
 * Pushes `colorVision.<mode>` onto `style`; null when a layer with that id is already active (the
 * Game pushed it itself, so it is not the applier's to release).
 */
export function pushColorVisionLayer(
  style: StyleState,
  mode: ActiveColorVisionMode,
): StyleLayer | null {
  registerColorVisionLayers(style.registry);
  const id = colorVisionLayerId(mode);
  if (style.layers().some((layer) => layer.id === id)) return null;
  return style.push(id);
}
