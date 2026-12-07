/**
 * The lazy half of the UI Theme's accessibility knobs (M18 contract §2.3): the High Contrast
 * variant and the Player Colours per Colour Vision Mode. `theme_accessibility.ts` imports this
 * module the first time either knob is used, so Games whose Players never turn them on do not load
 * it.
 *
 * @module
 */

export { highContrastVariables } from "./high_contrast.ts";
export { LOCAL_PLAYER_COLORS_BY_VISION } from "../local/local_player_colors_by_vision.ts";
