/**
 * Palette slots shared by every shipped preset and palette (M03 contract §3.6).
 *
 * @module
 */

/**
 * Slot ids every shipped preset and every shipped palette defines (test-enforced; custom presets are
 * not forced). Content that uses only these slots renders without magenta under Diorama, Storybook,
 * every shipped palette and every blend. The demo and the Diorama Reference Level use only these.
 */
export const SHARED_PALETTE_SLOTS: readonly string[] = [
  "cream",
  "warm-paper",
  "warm-gray",
  "ink",
  "light-wood",
  "wood",
  "dark-wood",
  "felt-grass",
  "soil",
  "pebble-blue-gray",
  "coral",
  "tomato",
  "sunflower",
  "sky-blue",
  "lavender",
  "bubblegum",
  "mint",
  "hero-primary",
  "hero-accent",
  "collectible",
  "hazard",
  "hazard-stripe",
  "sky",
  "horizon",
  "bounce",
  "shadow-tint",
  "ao-tint",
  "rim",
];

/** "White" slots allowed up to L 0.99 by checklist item 4 (all others: L <= 0.97). */
export const WHITE_SLOTS: readonly string[] = [
  "cream",
  "cloud",
  "cloud-shade",
  "foam",
  "hazard-stripe",
];
