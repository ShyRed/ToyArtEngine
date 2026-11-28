/**
 * The Quality Preset menu (M03 contract §13.5): an HTML `<select>` (Low / Medium / High) in the HUD
 * that switches `game.renderer` at runtime. UI is HTML over the canvas, never drawn into it.
 *
 * - Picking an entry calls `renderer.setQuality(level)`, which compiles the new graphs before the
 *   first Frame that shows them, and turns the automatic step-down off (the Player chose).
 * - A frame-phase System keeps the menu in step with the renderer: it shows the Quality Preset in
 *   use (also after `?quality=` or an automatic step-down) and is disabled while a switch compiles.
 *
 * `?quality=low|medium|high|auto` in the page URL picks the starting Quality Preset without the
 * menu. Browser only: `main.ts` passes the element; headless tests pass stand-ins.
 *
 * @module
 */

import {
  definePlugin,
  defineSystem,
  type Plugin,
  QUALITY_LEVELS,
  type QualityLevel,
  type Renderer,
} from "@toyart/engine";

/** The part of an HTML `<select>` the menu uses. Its option values are Quality Preset names. */
export interface QualitySelect {
  value: string;
  disabled: boolean;
  addEventListener(type: "change", listener: () => void): void;
  /** Hands keyboard focus back to the page, so arrow keys move the Player, not the menu. */
  blur(): void;
}

/** The part of `game.renderer` the menu uses. */
export type QualityRenderer = Pick<
  Renderer,
  "quality" | "qualitySwitching" | "setQuality" | "autoQuality"
>;

/** A Quality menu: pass `plugin` to createGame, then `connect(game.renderer)`. */
export interface QualityMenu {
  /** Plugin "demoQuality": System `demoQuality.syncMenu` (postRender) updates the `<select>`. */
  readonly plugin: Plugin;
  /** Starts listening to the `<select>`; call once, right after createGame. */
  connect(renderer: QualityRenderer): void;
}

/** True when `value` names a Quality Preset ("low", "medium", "high"). */
export function isQualityLevel(value: string): value is QualityLevel {
  return (QUALITY_LEVELS as readonly string[]).includes(value);
}

/** Creates the menu for `select`. Nothing happens until {@link QualityMenu.connect}. */
export function createQualityMenu(select: QualitySelect): QualityMenu {
  let renderer: QualityRenderer | null = null;
  /** True from a pick until its setQuality promise settles (the switch starts at the next Frame). */
  let picking = false;

  function onChange(): void {
    const level = select.value;
    select.blur();
    if (renderer === null || !isQualityLevel(level)) return;
    renderer.autoQuality = false;
    select.disabled = true;
    picking = true;
    // A failed switch logs TAE2008 and keeps the previous preset; syncMenu shows it again.
    renderer.setQuality(level).catch(() => {}).finally(() => {
      picking = false;
    });
  }

  const syncMenu = defineSystem({
    doc: "Shows the Quality Preset in use in the HUD menu; disabled while a switch compiles.",
    phase: "postRender",
    run() {
      if (renderer === null) return;
      const busy = picking || renderer.qualitySwitching;
      if (select.disabled !== busy) select.disabled = busy;
      if (!busy && select.value !== renderer.quality) select.value = renderer.quality;
    },
  });

  return {
    plugin: definePlugin({
      name: "demoQuality",
      doc: "The HTML Quality Preset menu in the HUD.",
      systems: { syncMenu },
    }),
    connect(target) {
      if (renderer !== null) return;
      renderer = target;
      select.value = target.quality;
      select.addEventListener("change", onChange);
    },
  };
}
