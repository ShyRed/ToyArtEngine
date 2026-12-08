/**
 * Art-style checks as data (exit criterion 1, M03 contract §3.7): checklist items 4, 5, 6 and 7 of
 * docs/art-style/README.md for a preset's palette and any extra palettes.
 *
 * | Item | Rule |
 * | ---- | ---- |
 * | 4 | slots except `rim` and WHITE_SLOTS: L <= 0.97; WHITE_SLOTS: L <= 0.99; no `#FFFFFF`/`#000000` except `rim`; darkest slot L >= 0.22 |
 * | 5 | `shadowTint` hue 250–305°, C >= 0.08; `aoTint` hue 270–305°; `shadows.minBrightness >= 0.55`; `shadows.strength` 0.30–0.65 |
 * | 6 | ΔL hero/hazard >= 0.15, hazard/collectible >= 0.25, hero/collectible >= 0.12; hero vs each readability background >= 0.15 (unless characters are outlined or an exception names the pair); the three pairs keep OKLab ΔE >= 0.10 under protanopia and deuteranopia |
 * | 7 | `shading.gradient.top` in [0.04, 0.08], `bottom` in [-0.12, -0.08] |
 * | slots | REQUIRED_PALETTE_SLOTS present |
 * | colorVision | M18 §13.2: with each `colorVision.<mode>` layer on the preset's palette and each extra palette, simulated: Signal Slots ΔE >= 0.10 apart, palette Signal Slots >= 0.08 from the ground slots (TAE4014, `color_vision_check.ts`) |
 *
 * Preset-level rules (item 5's lighting part, item 7, colorVision's UI colours) are reported once,
 * under the preset id; colorVision's palette rules are reported per palette, like item 6.
 *
 * @module
 */

import type { Hex } from "@toyart/core";
import { WHITE_SLOTS } from "../presets/shared_slots.ts";
import type { StylePalette, StylePreset } from "../style_preset.ts";
import { REQUIRED_PALETTE_SLOTS } from "../validate_style_preset.ts";
import { hexToOklab } from "../vector/oklab.ts";
import { simulateColorVision } from "./color_vision.ts";
import { colorVisionProblems } from "./color_vision_check.ts";
import { COLOR_VISION_LAYERS } from "../accessibility/color_vision_layers.ts";
import { READABILITY_BACKGROUNDS, READABILITY_EXCEPTIONS } from "./readability_backgrounds.ts";

/** One failed data-checkable checklist rule. */
export interface StyleCheckIssue {
  /**
   * Checklist item of docs/art-style/README.md, "slots" (a required gameplay slot is missing) or
   * "colorVision" (M18 §13.2: a Colour Vision Layer leaves Signal Slots too close, TAE4014).
   */
  readonly item: 4 | 5 | 6 | 7 | "slots" | "colorVision";
  /** Palette id (or the preset id for its own palette) the issue was found in. */
  readonly palette: string;
  readonly path: string;
  readonly message: string;
}

const HEX = /^#[0-9A-Fa-f]{6}$/;
const MAX_L = 0.97;
const MAX_WHITE_L = 0.99;
const MIN_DARKEST_L = 0.22;
const MIN_DELTA_L = { heroHazard: 0.15, hazardCollectible: 0.25, heroCollectible: 0.12 };
const MIN_BACKGROUND_DELTA_L = 0.15;
const MIN_SIMULATED_DELTA_E = 0.1;
/** Suffix of a background slot compared after the parallax L2 transform. */
const L2_SUFFIX = "@l2";

/** Pure; never throws. Empty array = passes every data-checkable checklist rule. */
export function checkStylePreset(
  preset: StylePreset,
  options?: { readonly palettes?: Readonly<Record<string, StylePalette>> },
): StyleCheckIssue[] {
  const issues: StyleCheckIssue[] = [];
  try {
    presetRules(preset, issues);
    const palettes: [string, Readonly<StylePalette>][] = [
      [preset.id, preset.palette],
      ...Object.entries(options?.palettes ?? {}),
    ];
    for (const [id, palette] of palettes) paletteRules(preset, id, palette, issues);
    for (const [id, palette] of palettes) colorVisionRules(preset, id, palette, issues);
  } catch (error) {
    issues.push({
      item: "slots",
      palette: preset?.id ?? "(preset)",
      path: "(root)",
      message: String(error),
    });
  }
  return issues;
}

/** OKLCH lightness of a hex color (pure). */
export function oklchLightness(hex: Hex): number {
  return hexToOklab(hex)[0];
}

/**
 * M18 §13.2: the shipped Colour Vision Layers over one palette, the preset's own or an extra one
 * (TAE4014). The UI colours belong to the preset, so only its own palette reports them.
 */
function colorVisionRules(
  preset: StylePreset,
  paletteId: string,
  palette: Readonly<StylePalette>,
  issues: StyleCheckIssue[],
): void {
  const own = palette === preset.palette;
  const layered = own ? preset : { ...preset, palette: palette as StylePalette };
  for (const mode of Object.keys(COLOR_VISION_LAYERS) as (keyof typeof COLOR_VISION_LAYERS)[]) {
    for (const problem of colorVisionProblems(layered, mode)) {
      if (!own && problem.path.includes(".ui.colors.")) continue;
      issues.push({
        item: "colorVision",
        palette: paletteId,
        path: problem.path,
        message: `TAE4014 (${mode}): ${problem.message}.`,
      });
    }
  }
}

function presetRules(preset: StylePreset, issues: StyleCheckIssue[]): void {
  const at = (item: 5 | 7, path: string, message: string) =>
    issues.push({ item, palette: preset.id, path, message });
  const { minBrightness, strength } = preset.lighting.shadows;
  if (!(minBrightness >= 0.55)) {
    at(5, "lighting.shadows.minBrightness", `${minBrightness} < 0.55: shadows go too dark.`);
  }
  if (!(strength >= 0.3 && strength <= 0.65)) {
    at(5, "lighting.shadows.strength", `${strength} is outside 0.30–0.65.`);
  }
  const { top, bottom } = preset.shading.gradient;
  if (!(top >= 0.04 && top <= 0.08)) at(7, "shading.gradient.top", `${top} is outside 0.04–0.08.`);
  if (!(bottom >= -0.12 && bottom <= -0.08)) {
    at(7, "shading.gradient.bottom", `${bottom} is outside -0.12–-0.08.`);
  }
}

function paletteRules(
  preset: StylePreset,
  id: string,
  palette: Readonly<StylePalette>,
  issues: StyleCheckIssue[],
): void {
  const at = (item: StyleCheckIssue["item"], path: string, message: string) =>
    issues.push({ item, palette: id, path, message });
  const slots = palette.slots ?? {};
  for (const slot of REQUIRED_PALETTE_SLOTS) {
    if (!isHex(slots[slot])) {
      at("slots", `palette.slots.${slot}`, `Missing gameplay slot "${slot}".`);
    }
  }
  noPureBlackOrWhite(slots, at);
  coloredShadows(palette, at);
  readableWithoutHue(preset, id, palette, at);
}

type Report = (item: StyleCheckIssue["item"], path: string, message: string) => void;

function noPureBlackOrWhite(slots: Readonly<Record<string, Hex>>, at: Report): void {
  let darkest = Infinity;
  let darkestSlot = "";
  for (const [slot, hex] of Object.entries(slots)) {
    if (!isHex(hex)) continue;
    const lightness = oklchLightness(hex);
    if (lightness < darkest) {
      darkest = lightness;
      darkestSlot = slot;
    }
    if (slot === "rim") continue;
    const upper = hex.toUpperCase();
    if (upper === "#FFFFFF" || upper === "#000000") {
      at(
        4,
        `palette.slots.${slot}`,
        `${upper} is pure ${upper === "#000000" ? "black" : "white"}.`,
      );
      continue;
    }
    const max = WHITE_SLOTS.includes(slot) ? MAX_WHITE_L : MAX_L;
    if (lightness > max) {
      at(4, `palette.slots.${slot}`, `L ${lightness.toFixed(3)} > ${max}.`);
    }
  }
  if (darkest < MIN_DARKEST_L) {
    at(
      4,
      `palette.slots.${darkestSlot}`,
      `Darkest slot L ${darkest.toFixed(3)} < ${MIN_DARKEST_L}.`,
    );
  }
}

function coloredShadows(palette: Readonly<StylePalette>, at: Report): void {
  if (isHex(palette.shadowTint)) {
    const { hue, chroma } = lch(palette.shadowTint);
    if (!(hue >= 250 && hue <= 305) || !(chroma >= 0.08)) {
      at(
        5,
        "palette.shadowTint",
        `Hue ${hue.toFixed(0)}°, C ${chroma.toFixed(3)}: need 250–305° and C >= 0.08.`,
      );
    }
  }
  if (isHex(palette.aoTint)) {
    const { hue } = lch(palette.aoTint);
    if (!(hue >= 270 && hue <= 305)) {
      at(5, "palette.aoTint", `Hue ${hue.toFixed(0)}°: need 270–305°.`);
    }
  }
}

function readableWithoutHue(
  preset: StylePreset,
  id: string,
  palette: Readonly<StylePalette>,
  at: Report,
): void {
  const slots = palette.slots ?? {};
  const hero = slots["hero-primary"];
  const hazard = slots["hazard"];
  const collectible = slots["collectible"];
  const pairs: [string, Hex | undefined, string, Hex | undefined, number][] = [
    ["hero-primary", hero, "hazard", hazard, MIN_DELTA_L.heroHazard],
    ["hazard", hazard, "collectible", collectible, MIN_DELTA_L.hazardCollectible],
    ["hero-primary", hero, "collectible", collectible, MIN_DELTA_L.heroCollectible],
  ];
  for (const [nameA, a, nameB, b, min] of pairs) {
    if (!isHex(a) || !isHex(b)) continue;
    const delta = Math.abs(oklchLightness(a) - oklchLightness(b));
    if (delta < min) {
      at(6, `palette.slots.${nameA}`, `ΔL to "${nameB}" is ${delta.toFixed(3)} < ${min}.`);
    }
    for (const kind of ["protanopia", "deuteranopia"] as const) {
      const deltaE = distance(simulateColorVision(a, kind), simulateColorVision(b, kind));
      if (deltaE < MIN_SIMULATED_DELTA_E) {
        at(
          6,
          `palette.slots.${nameA}`,
          `Under ${kind}, ΔE to "${nameB}" is ${deltaE.toFixed(3)} < 0.10.`,
        );
      }
    }
  }
  if (!isHex(hero) || preset.outline.targets.includes("characters")) return;
  const heroL = oklchLightness(hero);
  for (const background of backgroundsFor(preset, id, slots)) {
    if (READABILITY_EXCEPTIONS.some((e) => e.palette === id && e.background === background)) {
      continue;
    }
    const lightness = backgroundLightness(preset, palette, background);
    if (lightness === undefined) continue;
    const delta = Math.abs(heroL - lightness);
    if (delta < MIN_BACKGROUND_DELTA_L) {
      at(
        6,
        "palette.slots.hero-primary",
        `ΔL to background "${background}" is ${delta.toFixed(3)} < 0.15.`,
      );
    }
  }
}

/** READABILITY_BACKGROUNDS of the palette's family ("storybook/candy" -> "storybook"), else of the preset. */
function backgroundsFor(
  preset: StylePreset,
  paletteId: string,
  slots: Readonly<Record<string, Hex>>,
): readonly string[] {
  const family = paletteId.split("/")[0];
  if (Object.hasOwn(READABILITY_BACKGROUNDS, family)) return READABILITY_BACKGROUNDS[family];
  if (Object.hasOwn(READABILITY_BACKGROUNDS, preset.id)) return READABILITY_BACKGROUNDS[preset.id];
  return isHex(slots["felt-grass"]) ? ["felt-grass"] : [];
}

/** OKLab L of a background slot; "@l2" applies the parallax L2 transform (§6.3). */
function backgroundLightness(
  preset: StylePreset,
  palette: Readonly<StylePalette>,
  background: string,
): number | undefined {
  const l2 = background.endsWith(L2_SUFFIX);
  const slot = l2 ? background.slice(0, -L2_SUFFIX.length) : background;
  const hex = palette.slots[slot];
  if (!isHex(hex)) return undefined;
  if (!l2) return oklchLightness(hex);
  const { tint, lightness, contrast } = preset.parallax.l2;
  const horizonL = oklchLightness(palette.horizon);
  const tinted = oklchLightness(hex) + (horizonL - oklchLightness(hex)) * tint + lightness;
  return 0.75 + (tinted - 0.75) * contrast;
}

function lch(hex: Hex): { hue: number; chroma: number } {
  const [, a, b] = hexToOklab(hex);
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  return { hue, chroma: Math.hypot(a, b) };
}

function distance(a: Hex, b: Hex): number {
  const x = hexToOklab(a);
  const y = hexToOklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

function isHex(value: unknown): value is Hex {
  return typeof value === "string" && HEX.test(value);
}
