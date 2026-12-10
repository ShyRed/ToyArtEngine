/**
 * The one place the editor takes the M22 Studio primitives of `@toyart/ui` from (contract §2.2,
 * §5.3, §6.1): the Studio Theme CSS, the icon sprite URL and icon names.
 *
 * @module
 */

import { ICON_NAMES, type IconName } from "@toyart/ui";

export { ICON_SPRITE_URL, iconHref, STUDIO_THEME, studioThemeCss } from "@toyart/ui";
export type { IconName, StudioVariant } from "@toyart/ui";

/** `name` as an icon of the sprite, or undefined when the sprite has no such icon. */
export function asIconName(name: string): IconName | undefined {
  return (ICON_NAMES as readonly string[]).includes(name) ? name as IconName : undefined;
}
