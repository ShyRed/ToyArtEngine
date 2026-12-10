/**
 * The Player font table and the `@font-face` writer, loaded by the first `ui.fonts.load` (M22
 * §4.4): a separate chunk, so the face table, the fallback metrics and the CSS writer are not
 * eager JavaScript (§2.3, invariant 10).
 *
 * @module
 */

export { PLAYER_FONT_FILES } from "./font_faces.g.ts";
export { fontFacesCss } from "./font_face_css.ts";
