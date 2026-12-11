/**
 * Icons of inspector sections (EDT-30, M22 §9): one per engine Component; Components not listed
 * (a Game's own) show `box`.
 *
 * @module
 */

import type { IconName } from "../ui/ui_imports.ts";

/** Icon names by Component name. */
export const COMPONENT_ICONS: Readonly<Record<string, IconName>> = {
  transform: "move",
  name: "file-text",
  parent: "link",
  mesh: "box",
  model: "package",
  camera: "camera",
  light: "sun",
  rigidBody: "activity",
  collider: "boxes",
  characterController: "user",
  hidden: "eye-off",
  recipe: "recipe",
  kitGrid: "kit-brush",
  grassField: "grass-brush",
  toyFigure: "toy-figure",
  styleZone: "style-zone",
  musicZone: "music-zone",
  checkpoint: "checkpoint",
  spawner: "spawner",
  collectible: "coins",
  interactable: "hand",
  health: "heart",
  dialogue: "message-square",
  audioSource: "volume",
  particles: "sparkles",
};

/** The icon of a Component's section. */
export function componentIcon(component: string): IconName {
  return COMPONENT_ICONS[component] ?? "box";
}
