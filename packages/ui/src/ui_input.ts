/**
 * The one place `@toyart/ui` decides which `input` Resource it reads (menus, Screens, Glyphs,
 * localized control names). Everything in the package goes through {@link resolveUiInput} instead
 * of calling `world.resource("input")` itself, so local co-op (M20) can later route menus and
 * Glyphs to the input of the Player who owns them by changing this function alone.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { Input } from "@toyart/input";

/** The Input the Game's UI reads: today the World's single `input` Resource. */
export function resolveUiInput(world: World): Input {
  return world.resource("input");
}
