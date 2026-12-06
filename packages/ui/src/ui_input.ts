/**
 * The one place `@toyart/ui` decides which Input it reads (menus, Screens, Glyphs, localized
 * control names). Everything in the package goes through {@link resolveUiInput} instead of calling
 * `world.resource("input")` itself, so local co-op (M20 contract §5) routes menus and Glyphs to the
 * Input of the Player who owns them: the result is a Menu Input, which forwards every read to the
 * Menu Owner's Input (slot 0, the `input` Resource, while one Player plays).
 *
 * The ui runtime calls it once and hands its Menu Input to every part; nothing captures a slot's
 * Input, so joins and leaves are seen in the Frame they happen.
 *
 * @module
 */

import type { World } from "@toyart/core";
import type { LocalPlayers } from "@toyart/input";
import { MenuInput } from "./screens/menu_input.ts";

/** The `localPlayers` Resource, or null for a World without one (test fakes). */
function localPlayersOf(world: World): LocalPlayers | null {
  try {
    return world.resource("localPlayers");
  } catch {
    return null;
  }
}

/** A Menu Input over the World's `input` Resource (slot 0) and its `localPlayers` Resource. */
export function resolveUiInput(world: World): MenuInput {
  return new MenuInput(world.resource("input"), localPlayersOf(world));
}
