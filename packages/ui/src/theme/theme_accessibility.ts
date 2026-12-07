/**
 * The accessibility knobs of the UI Theme (M18 contract §13.2, §13.3, §13.5): Text Scale, High
 * Contrast and the Player Colours of a Colour Vision Mode. The theme writer (`theme_writer.ts`)
 * owns one {@link ThemeAccessibility} and calls it in its evaluate and write passes.
 *
 * - **Text Scale** (A11Y-03): `--toy-text-scale` on the Overlay root; every text size of the
 *   Overlay's style sheets multiplies by it.
 * - **High Contrast** (A11Y-08): `data-toy-high-contrast="true"` on the root and the variant of
 *   `high_contrast.ts` over the colour variables, recomputed only when a base colour changed.
 * - **Colour Vision Mode** (A11Y-02): the mode's Player Colours as `--toy-player-1..4` on the
 *   root; "off" removes them, so `BASE_CSS`'s defaults show again.
 *
 * The High Contrast variant and the colour table load on first use (`theme_accessibility_lazy.ts`,
 * §2.3); until they arrive the knob waits, and {@link ThemeAccessibility.whenLoaded} resolves once
 * they did. A still theme allocates nothing per Frame (PERF-05).
 *
 * @module
 */

import type { ColorVisionMode } from "@toyart/style";
import type { UiElement } from "../dom/ui_dom.ts";

/** Lowest `ui.theme.textScale`. */
export const UI_TEXT_SCALE_MIN = 1;
/** Highest `ui.theme.textScale`. */
export const UI_TEXT_SCALE_MAX = 2;

/** The lazily loaded module. */
type LazyModule = typeof import("./theme_accessibility_lazy.ts");

/** RangeError unless `scale` is a finite number in 1..2. */
export function checkTextScale(scale: number): void {
  if (!(Number.isFinite(scale) && scale >= UI_TEXT_SCALE_MIN && scale <= UI_TEXT_SCALE_MAX)) {
    throw new RangeError(`ui.theme.textScale must be 1..2, got ${String(scale)}`);
  }
}

/** The Text Scale, High Contrast and Player Colour state of one theme. */
export class ThemeAccessibility {
  /** High Contrast values by variable slot (null: the base value shows). */
  readonly overrides: (string | null)[];
  readonly #names: readonly string[];
  #textScale = 1;
  #highContrast = false;
  #colorVision: ColorVisionMode = "off";
  #lazy: LazyModule | null = null;
  #loading: Promise<void> | null = null;
  /** The base version the overrides were computed for (-1: none; -2: stale). */
  #overridesFor = -1;
  // What the last write put on the root.
  #root: UiElement | null = null;
  #writtenScale = Number.NaN;
  #writtenContrast: boolean | null = null;
  #writtenPlayers: ColorVisionMode | null = null;

  /** `names`: the theme variables in slot order (`UI_THEME_VARIABLES`). */
  constructor(names: readonly string[]) {
    this.#names = names;
    this.overrides = new Array(names.length).fill(null);
  }

  get textScale(): number {
    return this.#textScale;
  }

  set textScale(scale: number) {
    checkTextScale(scale);
    this.#textScale = scale;
  }

  get highContrast(): boolean {
    return this.#highContrast;
  }

  set highContrast(on: boolean) {
    if (on === this.#highContrast) return;
    this.#highContrast = on;
    // Off: the next evaluate clears the overrides; on: it computes them.
    if (on) this.#overridesFor = -2;
    if (on) this.#load();
  }

  get colorVision(): ColorVisionMode {
    return this.#colorVision;
  }

  set colorVision(mode: ColorVisionMode) {
    this.#colorVision = mode;
    if (mode !== "off") this.#load();
  }

  /** Resolves when the lazy half the knobs need has loaded (at once when none is needed). */
  whenLoaded(): Promise<void> {
    return this.#loading ?? Promise.resolve();
  }

  /**
   * Evaluate pass: recomputes the High Contrast overrides when it is on and the base values
   * changed since the last computation (`baseVersion` counts base changes); clears them when off.
   */
  evaluate(values: readonly string[], baseVersion: number): void {
    const lazy = this.#lazy;
    if (!this.#highContrast || lazy === null) {
      if (this.#overridesFor !== -1) {
        this.overrides.fill(null);
        this.#overridesFor = -1;
      }
      return;
    }
    if (this.#overridesFor === baseVersion) return;
    this.#overridesFor = baseVersion;
    const base: Record<string, string> = {};
    for (let slot = 0; slot < values.length; slot++) base[this.#names[slot]] = values[slot];
    const variant = lazy.highContrastVariables(base);
    for (let slot = 0; slot < values.length; slot++) {
      this.overrides[slot] = variant[this.#names[slot]] ?? null;
    }
  }

  /** Write pass: the text scale, the High Contrast attribute and the Player Colours on `root`. */
  write(root: UiElement): void {
    if (root !== this.#root) {
      this.#root = root;
      this.#writtenScale = Number.NaN;
      this.#writtenContrast = null;
      this.#writtenPlayers = null;
    }
    const scale = this.#textScale;
    if (scale !== this.#writtenScale) {
      this.#writtenScale = scale;
      root.style.setProperty("--toy-text-scale", String(scale));
    }
    const contrast = this.#highContrast && this.#lazy !== null;
    if (contrast !== this.#writtenContrast) {
      this.#writtenContrast = contrast;
      if (contrast) root.setAttribute("data-toy-high-contrast", "true");
      else root.removeAttribute("data-toy-high-contrast");
    }
    const mode = this.#lazy === null ? "off" : this.#colorVision;
    if (mode !== this.#writtenPlayers) {
      const previous = this.#writtenPlayers;
      this.#writtenPlayers = mode;
      const colors = this.#lazy?.LOCAL_PLAYER_COLORS_BY_VISION[mode] ?? null;
      for (let slot = 0; slot < 4; slot++) {
        const name = `--toy-player-${slot + 1}`;
        if (mode === "off" || colors === null) {
          if (previous !== null && previous !== "off") root.style.removeProperty(name);
        } else {
          root.style.setProperty(name, colors[slot]);
        }
      }
    }
  }

  #load(): void {
    if (this.#loading !== null) return;
    this.#loading = import("./theme_accessibility_lazy.ts").then((module) => {
      this.#lazy = module;
      if (this.#highContrast) this.#overridesFor = -2;
    });
  }
}
