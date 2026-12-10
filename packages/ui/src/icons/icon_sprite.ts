/**
 * The icon sprite's URL (UI-21, M22 contract §5.3, ADR 0139): `toy-icons.svg` is one external SVG
 * of `<symbol id="toy-icon-<name>">` elements, referenced by `<use href>`, so icons cost no
 * JavaScript. The `new URL` with a literal path lets Vite emit the sprite as a hashed asset.
 *
 * The name check (`isIconName`, `nearestIconName`, TAE2027) lives in `icon_check.ts`, which
 * `<toy-icon>` loads on demand, so the name list is not eager JavaScript (§2.3).
 *
 * @module
 */

import type { IconName } from "./icon_names.g.ts";

/** Hashed URL of toy-icons.svg (`new URL(…, import.meta.url).href`). */
export const ICON_SPRITE_URL: string =
  new URL("../../assets/icons/toy-icons.svg", import.meta.url).href;

/** `${ICON_SPRITE_URL}#toy-icon-${name}`. */
export function iconHref(name: IconName): string {
  return `${ICON_SPRITE_URL}#toy-icon-${name}`;
}
