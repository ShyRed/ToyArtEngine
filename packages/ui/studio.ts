/**
 * @toyart/ui/studio (EDT-27, M22 contract §6): the Studio Theme of the engine tools (editor, Dev
 * Tools, Tool Dock, profiler, console) with its Inter and JetBrains Mono faces.
 *
 * A subpath of its own, not part of `@toyart/ui`'s main entry, because the Studio font table
 * (`studio_font_faces.g.ts`) resolves its WOFF2 files with `new URL(..., import.meta.url)`: a
 * bundler emits those files for every module in the graph, even one tree-shaking drops. Only the
 * editor and the dev tools import this entry, so a plain production build ships neither Inter nor
 * JetBrains Mono (§2.3, checked by `apps/sandbox/check_production_bundle.ts`).
 *
 * @module
 */

export type { StudioPalette, StudioVariant } from "./src/theme/studio_theme.ts";
export { STUDIO_THEME, studioThemeCss } from "./src/theme/studio_theme.ts";
export { STUDIO_SCOPE } from "./src/theme/studio_components_css.ts";
