/**
 * The one place the editor takes the M22 Studio primitives of `@toyart/ui` from (contract §2.2,
 * §5.3, §6.1): the Studio Theme CSS, the icon sprite URL and icon names.
 *
 * INTEGRATION: stream A adds these exports to `@toyart/ui` in parallel. Until they land, this file
 * holds stand-ins with the contract's signatures; at integration it becomes
 * `export { ICON_SPRITE_URL, iconHref, STUDIO_THEME, studioThemeCss } from "@toyart/ui";` plus
 * `export type { IconName, StudioVariant } from "@toyart/ui";`, and nothing else in the editor
 * changes.
 *
 * @module
 */

/** An icon of the sprite (stand-in for `@toyart/ui`'s generated union). */
export type IconName = string;

/** The Studio Theme variant. */
export type StudioVariant = "dark" | "light";

/** Hashed URL of `toy-icons.svg` (stand-in: empty until `@toyart/ui` provides it). */
export const ICON_SPRITE_URL: string = "";

/** `${ICON_SPRITE_URL}#toy-icon-${name}`. */
export function iconHref(name: IconName): string {
  return `${ICON_SPRITE_URL}#toy-icon-${name}`;
}

/** Studio primitives, tokens, fonts and shared Studio component CSS (stand-in: none). */
export function studioThemeCss(): string {
  return "";
}
