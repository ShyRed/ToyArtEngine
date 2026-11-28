/**
 * Shipped named palettes (STY-09, M03 contract §3.6), registered by every style Plugin. A string
 * `palette` override ("storybook/twilight") expands to one of these (or a Game-registered palette).
 *
 * - "diorama" = `dioramaPreset.palette`; "storybook/meadow" = `storybookPreset.palette`.
 * - "storybook/candy" and "storybook/twilight": the candy and twilight columns of storybook.md's
 *   palette table for every slot it lists; slot `sky` and `palette.sky` = sky-top, `cloud-shade` =
 *   cloud, the palette keys follow their slots; `felt-grass`, `coral` and `tomato` are each
 *   palette's own (derived against its hero, §3.6 table); every other slot is copied from meadow.
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import { deepFreeze } from "../deep_freeze.ts";
import type { StylePalette } from "../style_preset.ts";
import { dioramaPreset } from "./diorama.ts";
import { storybookPreset } from "./storybook.ts";

/** Ids of the shipped palettes. */
export type ShippedPaletteId =
  | "diorama"
  | "storybook/meadow"
  | "storybook/candy"
  | "storybook/twilight";

/** One storybook.md palette column plus the per-palette toy slots of §3.6. */
type StorybookColumn = Readonly<Record<string, Hex>>;

/** storybook.md "Palettes", column `candy`, plus §3.6's candy felt-grass, coral, tomato. */
const CANDY: StorybookColumn = {
  "sky-top": "#FF9FD2",
  "horizon": "#FFE3F1",
  "grass-cap": "#7FE0C9",
  "grass-cap-shade": "#3FB3A8",
  "soil": "#F6C1E0",
  "soil-pattern": "#E58FC0",
  "block-accent": "#FFF07A",
  "hill-near": "#B7F0D8",
  "hill-far": "#D8C7FF",
  "cloud": "#FFF6FB",
  "cream": "#FFF4EC",
  "hero-primary": "#E33A88",
  "hero-accent": "#7A5CFF",
  "collectible": "#FFC21A",
  "hazard": "#5B2A86",
  "hazard-stripe": "#FFE3F1",
  "flower-1": "#FF8A5C",
  "flower-2": "#70D6FF",
  "flower-3": "#C9F26B",
  "shadow-tint": "#8A5FC9",
  "rim": "#FFF0FA",
  "ink": "#4A2B5E",
  "felt-grass": "#7CE2BD",
  "coral": "#F99C7C",
  "tomato": "#E9622E",
};

/** storybook.md "Palettes", column `twilight`, plus §3.6's twilight felt-grass, coral, tomato. */
const TWILIGHT: StorybookColumn = {
  "sky-top": "#3B2E7E",
  "horizon": "#FFC2CC",
  "grass-cap": "#4CC3A0",
  "grass-cap-shade": "#2A7F86",
  "soil": "#7A4FA8",
  "soil-pattern": "#9C72CF",
  "block-accent": "#FFC24D",
  "hill-near": "#5E5AB8",
  "hill-far": "#8A6FC4",
  "cloud": "#FFD6E0",
  "cream": "#F3E6FF",
  "hero-primary": "#FF6B6B",
  "hero-accent": "#7FDBFF",
  "collectible": "#FFD84D",
  "hazard": "#5A1A5E",
  "hazard-stripe": "#FFD1E8",
  "flower-1": "#FF9EC4",
  "flower-2": "#9BE8FF",
  "flower-3": "#FFE14D",
  "shadow-tint": "#2C2A6E",
  "rim": "#FFD1E8",
  "ink": "#1E1A40",
  "felt-grass": "#1C7B5A",
  "coral": "#EA9D60",
  "tomato": "#B2392B",
};

/** A full palette: meadow, with a storybook.md column applied (§3.6 rules). */
function storybookPalette(column: StorybookColumn): StylePalette {
  const meadow = storybookPreset.palette;
  const slots: Record<string, Hex> = { ...meadow.slots, ...column };
  slots["sky"] = column["sky-top"];
  slots["cloud-shade"] = column["cloud"];
  return {
    slots,
    ink: column["ink"],
    shadowTint: column["shadow-tint"],
    aoTint: meadow.aoTint,
    sky: column["sky-top"],
    horizon: column["horizon"],
    bounce: meadow.bounce,
  };
}

/** Full palettes registered by every style Plugin. A string `palette` override expands to one. */
export const SHIPPED_PALETTES: Readonly<Record<ShippedPaletteId, Readonly<StylePalette>>> =
  deepFreeze({
    "diorama": structuredClone(dioramaPreset.palette) as StylePalette,
    "storybook/meadow": structuredClone(storybookPreset.palette) as StylePalette,
    "storybook/candy": storybookPalette(CANDY),
    "storybook/twilight": storybookPalette(TWILIGHT),
  });
