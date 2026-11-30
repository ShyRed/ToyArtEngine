/**
 * The Overlay Slots and layers (UI-01, M05 contract §4.1, §4.2).
 *
 * @module
 */

/** The Overlay Slots of UI-01, in DOM order. */
export const OVERLAY_SLOTS: readonly [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
  "modal",
  "toast",
] = [
  "top-left",
  "top",
  "top-right",
  "left",
  "center",
  "right",
  "bottom-left",
  "bottom",
  "bottom-right",
  "modal",
  "toast",
];

/** One of the eleven Overlay Slot names. */
export type OverlaySlotName = (typeof OVERLAY_SLOTS)[number];

/** Fixed Overlay layers (z-order bottom to top); `editor` (M08 §19) holds the in-game editor. */
export type OverlayLayerName =
  | "world"
  | "hud"
  | "touch"
  | "fade"
  | "modal"
  | "toast"
  | "dev"
  | "editor";

/** Every layer, bottom to top. */
export const OVERLAY_LAYERS: readonly OverlayLayerName[] = [
  "world",
  "hud",
  "touch",
  "fade",
  "modal",
  "toast",
  "dev",
  "editor",
];

/** True for one of the eleven slot names. */
export function isOverlaySlotName(name: unknown): name is OverlaySlotName {
  return typeof name === "string" && (OVERLAY_SLOTS as readonly string[]).includes(name);
}
