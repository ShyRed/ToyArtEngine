/**
 * The theme part of the ui runtime (`createTheme`, UI-09, M05 contract §6.2): computes the UI
 * Theme variables in the evaluate pass and writes only the changed ones on the Overlay root in the
 * write pass.
 *
 * - Source "style": the UI colours and sizes of the evaluated Style Vector, lerped from
 *   `previousVector` to `vector` by `time.alpha` (OKLab); fonts from `style.preset.ui`, read only
 *   when `style.version` changed. A pinned Style Preset (`setSource(name)`) uses that preset's tokens.
 * - Each variable has a slot with its last value. A colour whose OKLab value is unchanged is skipped;
 *   a changed one is reduced to its exact 8-bit key and formatted through a 64-entry cache per
 *   variable, so a still style allocates and writes nothing and a Style Transition writes each
 *   changing variable once per Frame.
 * - Since M22 (§3.2) it writes the primitive tier (`--toy-p-*`, `UI_THEME_VARIABLES`) only, the
 *   derived primitives of `theme_derived.ts` included (recomputed only when an input hex changed);
 *   `tokens_css.ts` maps the semantic tokens onto them, so a Game that sets a semantic token on
 *   the Overlay root still overrides the preset.
 *
 * @module
 */

import { type ColorVisionMode, hexToOklab, styleChannel, type UiTokens } from "@toyart/style";
import type { Hex } from "@toyart/core";
import type { UiFrameInfo, UiFramePart } from "../bindings/flush.ts";
import type { UiPartDeps } from "../ui_runtime.ts";
import { HexCache, oklabHexKey } from "./color_format_cache.ts";
import { depthOklab, pickOnColor, softShadow } from "./theme_colors.ts";
import {
  DERIVED_PRIMITIVE_KEYS,
  type DerivedPrimitives,
  derivedPrimitives,
} from "./theme_derived.ts";
import { ThemeAccessibility } from "./theme_accessibility.ts";
import {
  colorPrimitive,
  READABLE_FONT,
  READABLE_LETTER_SPACING,
  READABLE_TEXT_BOOST,
  THEME_COLOR_KEYS,
  THEME_DEPTH_KEYS,
  THEME_ON_KEYS,
  THEME_SIZE_VARIABLES,
  UI_THEME_VARIABLES,
} from "./theme_variables.ts";

/** The UI Theme control (`ui.theme`). */
export interface UiTheme {
  /** "style" follows the evaluated Style Vector; a Style Preset name pins the UI Theme to that preset. */
  readonly source: "style" | string;
  /** Unknown preset: TAE4003 from the style registry. */
  setSource(source: "style" | string): void;
  /** True when `source` is "style" or a registered Style Preset (settings check it before setSource). */
  isKnownSource(source: string): boolean;
  /** Swap the font variables for --toy-font-readable. */
  readableFont: boolean;
  /**
   * Since M18 (A11Y-03, §13.3): multiplies every UI text size (`--toy-text-scale` on the Overlay
   * root), 1..2. Default 1. A RangeError outside 1..2.
   */
  textScale: number;
  /**
   * Since M18 (A11Y-08, §13.5): the High Contrast variant of the colour variables (text ≥ 7:1,
   * solid panels, 3 px borders, 4 px focus ring) and `data-toy-high-contrast="true"` on the root.
   * Default false. The variant loads on first use and shows from the Frame after it arrived.
   */
  highContrast: boolean;
  /**
   * Since M18 (A11Y-02, §13.2): the Colour Vision Mode whose Player Colours the root carries
   * (`--toy-player-1..4`); "off" keeps the defaults. Default "off".
   */
  colorVision: ColorVisionMode;
  /** Increments whenever any variable value changed (tests). */
  readonly version: number;
}

/** The theme part: `ui.theme` plus the flush hooks. */
export interface UiThemePart extends UiFramePart {
  readonly theme: UiTheme;
  /** Resolves when the lazily loaded accessibility half (High Contrast, Player Colours) arrived. */
  whenLoaded(): Promise<void>;
}

const COLOR_COUNT = THEME_COLOR_KEYS.length;
const slotOf = (name: string): number => UI_THEME_VARIABLES.indexOf(name);
const COLOR_SLOT = THEME_COLOR_KEYS.map((key) => slotOf(colorPrimitive(key)));
const COLOR_INDEX = new Map<string, number>(THEME_COLOR_KEYS.map((key, index) => [key, index]));
const DEPTH = THEME_DEPTH_KEYS.map((key) => ({
  color: COLOR_INDEX.get(key)!,
  slot: slotOf(`--toy-p-${key}-depth`),
}));
const TEXT = COLOR_INDEX.get("text")!;
const PANEL = COLOR_INDEX.get("panel")!;
const FOCUS = COLOR_INDEX.get("focus")!;
const DANGER = COLOR_INDEX.get("danger")!;
const SUCCESS = COLOR_INDEX.get("success")!;
const SECONDARY = COLOR_INDEX.get("secondary")!;
const ON = THEME_ON_KEYS.map((key) => ({
  color: COLOR_INDEX.get(key)!,
  slot: slotOf(`--toy-p-on-${key}`),
}));
/** The colours the derived primitives follow (theme_derived.ts). */
const DERIVED_FROM = [PANEL, TEXT, FOCUS, DANGER, SUCCESS, SECONDARY];
const DERIVED_SLOT = DERIVED_PRIMITIVE_KEYS.map((key) => slotOf(colorPrimitive(key)));
const SIZE_SLOT = THEME_SIZE_VARIABLES.map(([name]) => slotOf(name));
const SHADOW_SLOT = slotOf("--toy-p-shadow-soft");
const FONT_DISPLAY_SLOT = slotOf("--toy-p-font-display");
const FONT_BODY_SLOT = slotOf("--toy-p-font-body");
const LETTER_SPACING_SLOT = slotOf("--toy-p-letter-spacing");
const TEXT_BOOST_SLOT = slotOf("--toy-p-text-boost");

/** Creates the theme part of one runtime. */
export function createTheme(deps: UiPartDeps): UiThemePart {
  const style = deps.style;
  const slotCount = UI_THEME_VARIABLES.length;
  const values: string[] = new Array(slotCount).fill("");
  const written: (string | null)[] = new Array(slotCount).fill(null);
  // Style Vector offsets of the UI channels (built once).
  const colorOffsets = THEME_COLOR_KEYS.map((key) => styleChannel(`ui.colors.${key}`));
  const sizeOffsets = THEME_SIZE_VARIABLES.map(([, path]) => styleChannel(path));
  // Per-Frame state: lerped colours, the last ones, hex keys, change flags, formatters.
  const lab = new Float64Array(COLOR_COUNT * 3);
  const lastLab = new Float64Array(COLOR_COUNT * 3).fill(Number.NaN);
  const hexKeys = new Float64Array(COLOR_COUNT).fill(Number.NaN);
  /** The OKLab value changed this Frame (depth colours follow it exactly). */
  const labChanged = new Uint8Array(COLOR_COUNT);
  /** The formatted hex changed this Frame (labels, shadow and Glyph colours follow it). */
  const hexChanged = new Uint8Array(COLOR_COUNT);
  const colorCaches = THEME_COLOR_KEYS.map(() => new HexCache());
  const depthCaches = DEPTH.map(() => new HexCache());
  const depthLab = new Float64Array(3);
  const scratch = new Float64Array(3);
  const shadows = new Map<string, string>();
  const derivedCache = new Map<string, DerivedPrimitives>();
  const sizes = new Float64Array(SIZE_SLOT.length).fill(Number.NaN);
  // This Frame's clamped alpha and unrounded sizes. Hot helpers read fractions from typed arrays
  // and take only integer arguments: a fraction passed as an argument is boxed (allocated) in code
  // V8 has not fully optimized yet, which the PERF-05 flush gate would catch.
  const frameAlpha = new Float64Array(1);
  const targetSizes = new Float64Array(SIZE_SLOT.length);
  let pinned:
    | { name: string; lab: Float64Array; sizes: Float64Array; tokens: Readonly<UiTokens> }
    | null = null;
  let source = "style";
  let readableFont = false;
  let fontsFor = Number.NaN; // style.version (or -1 pinned) the font slots were read at
  let fontsReadable: boolean | null = null;
  let version = 0;
  let root: unknown = null;
  /** Counts changes of the base values (the High Contrast variant follows them). */
  let baseVersion = 0;
  const accessibility = new ThemeAccessibility(UI_THEME_VARIABLES);

  const setValue = (slot: number, value: string) => {
    if (values[slot] === value) return;
    values[slot] = value;
    baseVersion += 1;
  };
  const sizeValues = THEME_SIZE_VARIABLES.map(() => new Map<number, string>());
  /** Rounds `targetSizes[index]` to half pixels and formats it when it changed. */
  const applySize = (index: number) => {
    const rounded = Math.round(targetSizes[index] * 2) / 2;
    if (rounded === sizes[index]) return;
    sizes[index] = rounded;
    let text = sizeValues[index].get(rounded);
    if (text === undefined) {
      text = `${rounded}px`;
      sizeValues[index].set(rounded, text);
    }
    setValue(SIZE_SLOT[index], text);
  };

  const evaluateColors = () => {
    const alpha = frameAlpha[0];
    const current = style.vector;
    const previous = style.previousVector;
    const pinnedLab = pinned?.lab ?? null;
    for (let i = 0; i < COLOR_COUNT; i++) {
      const o = i * 3;
      if (pinnedLab !== null) {
        lab[o] = pinnedLab[o];
        lab[o + 1] = pinnedLab[o + 1];
        lab[o + 2] = pinnedLab[o + 2];
      } else {
        const offset = colorOffsets[i];
        for (let c = 0; c < 3; c++) {
          const from = previous[offset + c];
          lab[o + c] = from + (current[offset + c] - from) * alpha;
        }
      }
      hexChanged[i] = 0;
      labChanged[i] = lab[o] === lastLab[o] && lab[o + 1] === lastLab[o + 1] &&
          lab[o + 2] === lastLab[o + 2]
        ? 0
        : 1;
      if (labChanged[i] === 0) continue; // a still style: no formatting, no allocation
      lastLab[o] = lab[o];
      lastLab[o + 1] = lab[o + 1];
      lastLab[o + 2] = lab[o + 2];
      const key = oklabHexKey(lab[o], lab[o + 1], lab[o + 2], scratch);
      if (key === hexKeys[i]) continue;
      hexKeys[i] = key;
      hexChanged[i] = 1;
      setValue(COLOR_SLOT[i], colorCaches[i].format(key, lab[o], lab[o + 1], lab[o + 2]));
    }
  };

  const evaluateDerived = () => {
    for (let d = 0; d < DEPTH.length; d++) {
      const { color, slot } = DEPTH[d];
      if (labChanged[color] === 0) continue;
      const o = color * 3;
      depthOklab(lab[o], lab[o + 1], lab[o + 2], depthLab, 0, scratch);
      const key = oklabHexKey(depthLab[0], depthLab[1], depthLab[2], scratch);
      setValue(slot, depthCaches[d].format(key, depthLab[0], depthLab[1], depthLab[2]));
    }
    const text = values[COLOR_SLOT[TEXT]] as Hex;
    const panel = values[COLOR_SLOT[PANEL]] as Hex;
    const inkChanged = hexChanged[TEXT] === 1 || hexChanged[PANEL] === 1;
    for (let i = 0; i < ON.length; i++) {
      const { color, slot } = ON[i];
      if (inkChanged || hexChanged[color] === 1) {
        setValue(slot, pickOnColor(values[COLOR_SLOT[color]], text, panel));
      }
    }
    if (hexChanged[TEXT] === 1) {
      let shadow = shadows.get(text);
      if (shadow === undefined) {
        if (shadows.size >= 64) shadows.clear();
        shadow = softShadow(text);
        shadows.set(text, shadow);
      }
      setValue(SHADOW_SLOT, shadow);
    }
    evaluateDerivedPrimitives();
  };

  /** The M22 derived primitives, recomputed only when one of their input hexes changed. */
  const evaluateDerivedPrimitives = () => {
    let changed = false;
    for (let i = 0; i < DERIVED_FROM.length; i++) {
      if (hexChanged[DERIVED_FROM[i]] === 1) changed = true;
    }
    if (!changed) return;
    const panel = values[COLOR_SLOT[PANEL]];
    const text = values[COLOR_SLOT[TEXT]];
    const focus = values[COLOR_SLOT[FOCUS]];
    const danger = values[COLOR_SLOT[DANGER]];
    const success = values[COLOR_SLOT[SUCCESS]];
    const secondary = values[COLOR_SLOT[SECONDARY]];
    const key = panel + text + focus + danger + success + secondary;
    let found = derivedCache.get(key);
    if (found === undefined) {
      if (derivedCache.size >= 64) derivedCache.clear();
      found = derivedPrimitives({ panel, text, focus, danger, success, secondary });
      derivedCache.set(key, found);
    }
    for (let i = 0; i < DERIVED_PRIMITIVE_KEYS.length; i++) {
      setValue(DERIVED_SLOT[i], found[DERIVED_PRIMITIVE_KEYS[i]]);
    }
  };

  const evaluateSizes = () => {
    const pinnedSizes = pinned?.sizes ?? null;
    if (pinnedSizes !== null) {
      targetSizes.set(pinnedSizes);
    } else {
      const alpha = frameAlpha[0];
      const current = style.vector;
      const previous = style.previousVector;
      for (let i = 0; i < sizeOffsets.length; i++) {
        const from = previous[sizeOffsets[i]];
        targetSizes[i] = from + (current[sizeOffsets[i]] - from) * alpha;
      }
    }
    for (let i = 0; i < targetSizes.length; i++) applySize(i);
  };

  const evaluateFonts = () => {
    const at = pinned === null ? style.version : -1;
    if (at === fontsFor && readableFont === fontsReadable) return;
    fontsFor = at;
    fontsReadable = readableFont;
    const ui = pinned?.tokens ?? style.preset.ui;
    setValue(FONT_DISPLAY_SLOT, readableFont ? READABLE_FONT : ui.fontDisplay);
    setValue(FONT_BODY_SLOT, readableFont ? READABLE_FONT : ui.fontBody);
    setValue(LETTER_SPACING_SLOT, readableFont ? READABLE_LETTER_SPACING : "normal");
    setValue(TEXT_BOOST_SLOT, readableFont ? READABLE_TEXT_BOOST : "0px");
  };

  const theme: UiTheme = {
    get source() {
      return source;
    },
    setSource(next) {
      if (next === source) return;
      if (next === "style") {
        pinned = null;
      } else {
        const tokens = style.registry.preset(next).ui; // TAE4003 when unknown
        const pinnedLab = new Float64Array(COLOR_COUNT * 3);
        THEME_COLOR_KEYS.forEach((key, i) => hexToOklab(tokens.colors[key], pinnedLab, i * 3));
        const { radius } = tokens;
        const sizes = Float64Array.of(
          radius.s,
          radius.m,
          radius.l,
          tokens.borderWidth,
          tokens.depth,
        );
        pinned = { name: next, lab: pinnedLab, sizes, tokens };
      }
      source = next;
      fontsFor = Number.NaN;
    },
    isKnownSource(name) {
      if (name === "style") return true;
      try {
        style.registry.preset(name);
        return true;
      } catch {
        return false;
      }
    },
    get readableFont() {
      return readableFont;
    },
    set readableFont(on: boolean) {
      readableFont = on;
    },
    get textScale() {
      return accessibility.textScale;
    },
    set textScale(scale: number) {
      accessibility.textScale = scale;
    },
    get highContrast() {
      return accessibility.highContrast;
    },
    set highContrast(on: boolean) {
      accessibility.highContrast = on;
    },
    get colorVision() {
      return accessibility.colorVision;
    },
    set colorVision(mode: ColorVisionMode) {
      accessibility.colorVision = mode;
    },
    get version() {
      return version;
    },
  };

  return {
    theme,
    whenLoaded: () => accessibility.whenLoaded(),
    evaluate(frame: UiFrameInfo) {
      frameAlpha[0] = Math.min(1, Math.max(0, frame.alpha));
      evaluateColors();
      evaluateDerived();
      evaluateSizes();
      evaluateFonts();
      accessibility.evaluate(values, baseVersion);
    },
    write() {
      const target = deps.overlay.root;
      if (target === null) return;
      if (target !== root) {
        root = target; // a new root (attach): every variable is written once
        written.fill(null);
      }
      let changed = false;
      const overrides = accessibility.overrides;
      for (let slot = 0; slot < slotCount; slot++) {
        const value = overrides[slot] ?? values[slot];
        if (value === "" || written[slot] === value) continue;
        written[slot] = value;
        target.style.setProperty(UI_THEME_VARIABLES[slot], value);
        changed = true;
      }
      accessibility.write(target);
      if (changed) version += 1;
    },
  };
}
