/** @jsxImportSource preact */
/**
 * The dev tools panel (M05 §15.2, DEV-20): a docked `.toy-panel` in the `dev` layer (top right,
 * below the safe area) that pushes no Binding Context. Rows: pause / resume / step 1, a time scale
 * slider 0–4, the Quality Preset, the Style Preset with a "transition 2 s" checkbox, toggles for
 * physics debug, wireframe and the F3 overlay, the locale, the UI Theme, the gamepad Glyph style,
 * and a disabled "Net JSON" row (M09). Every label comes from an `engine.dev.*` String Table key
 * (I15); every control carries `data-toyart-dev-tool="<name>"` for tests. It is mouse-driven, so
 * native `select` elements are fine here (I12 covers Game menus only). Marker attribute
 * `data-toyart-dev-tools` (a `check:bundle` forbidden string).
 *
 * @module
 */

import type { StylePresetId } from "@toyart/style";
import type { GamepadGlyphStyle } from "@toyart/ui";
import { useBound, useUi } from "@toyart/ui/preact";
import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import type { BrowserGame } from "../../game.ts";

/** Quality choices of the panel ("auto" turns the step-down monitor on). */
const QUALITIES = ["auto", "low", "medium", "high"] as const;
/** Gamepad Glyph styles of the engine defaults. */
const GLYPH_STYLES: readonly GamepadGlyphStyle[] = ["position", "numbered"];
/** Seconds of the Style Preset transition when its checkbox is on. */
const STYLE_TRANSITION_S = 2;

/** Inline layout (the dev layer has no stylesheet of its own). */
const PANEL_STYLE = { display: "grid", gap: "6px", maxWidth: "min(22rem, 90vw)" };
const ROW_STYLE = { display: "flex", justifyContent: "space-between", gap: "12px" };

/** Props of {@link DevToolsPanel}. */
export interface DevToolsPanelProps {
  readonly game: BrowserGame;
  /** Style Preset ids offered by the Style and UI Theme selects. */
  readonly stylePresets: readonly string[];
}

/** One labelled row; `label` is already localized. */
function Row(props: { readonly label: string; readonly children?: ComponentChildren }) {
  return (
    <label class="toy-dev-tools__row" style={ROW_STYLE}>
      <span class="toy-dev-tools__label">{props.label}</span>
      {props.children}
    </label>
  );
}

/** The current value of an input or select event target. */
const valueOf = (event: Event) => (event.currentTarget as HTMLInputElement).value;
/** The checked state of a checkbox event target. */
const checkedOf = (event: Event) => (event.currentTarget as HTMLInputElement).checked;

/** The dev tools panel component. */
export function DevToolsPanel({ game, stylePresets }: DevToolsPanelProps) {
  const ui = useUi();
  const t = (key: string) => ui.localization.t(key);
  useBound(() => ui.localization.version); // labels follow the locale
  const paused = useBound(() => game.time.paused);
  const scale = useBound(() => game.time.scale);
  const quality = useBound(() => (game.renderer.autoQuality ? "auto" : game.renderer.quality));
  const physics = useBound(() => game.debug.physics);
  const wireframe = useBound(() => game.debug.wireframe);
  const overlay = useBound(() => game.debug.overlay);
  const locale = useBound(() => ui.localization.locale);
  const theme = useBound(() => ui.theme.source);
  const glyphStyle = useBound(() => ui.glyphs.gamepadStyle);
  const [transition, setTransition] = useState(false);
  const [style, setStyle] = useState(Object.keys(game.style.base.blend)[0] ?? "diorama");

  const changeQuality = (value: string) => {
    game.renderer.autoQuality = value === "auto";
    if (value !== "auto") void game.renderer.setQuality(value as "low" | "medium" | "high");
  };
  const changeStyle = (preset: string) => {
    setStyle(preset);
    const spec = preset as StylePresetId; // Game presets too (unknown: TAE4003)
    if (transition) game.style.transition(spec, { durationS: STYLE_TRANSITION_S });
    else game.style.set(spec);
  };

  return (
    <section
      class="toy-panel toy-dev-tools"
      data-toyart-dev-tools=""
      aria-label={t("engine.dev.title")}
      style={PANEL_STYLE}
    >
      <h2 class="toy-dev-tools__title">{t("engine.dev.title")}</h2>
      <div class="toy-dev-tools__buttons">
        <button
          type="button"
          data-toyart-dev-tool="pause"
          disabled={paused}
          onClick={() => game.time.pause()}
        >
          {t("engine.dev.pause")}
        </button>
        <button
          type="button"
          data-toyart-dev-tool="resume"
          disabled={!paused}
          onClick={() => game.time.resume()}
        >
          {t("engine.dev.resume")}
        </button>
        <button type="button" data-toyart-dev-tool="step" onClick={() => game.step(1)}>
          {t("engine.dev.step")}
        </button>
      </div>
      <Row label={t("engine.dev.timeScale")}>
        <input
          type="range"
          min="0"
          max="4"
          step="0.05"
          value={String(scale)}
          data-toyart-dev-tool="timeScale"
          onInput={(event) => game.time.setScale(Number(valueOf(event)))}
          onChange={(event) => game.time.setScale(Number(valueOf(event)))}
        />
        <output>{ui.localization.formatNumber(scale)}</output>
      </Row>
      <Row label={t("engine.dev.quality")}>
        <select
          value={quality}
          data-toyart-dev-tool="quality"
          onChange={(event) => changeQuality(valueOf(event))}
        >
          {QUALITIES.map((level) => <option key={level} value={level}>{level}</option>)}
        </select>
      </Row>
      <Row label={t("engine.dev.style")}>
        <select
          value={style}
          data-toyart-dev-tool="style"
          onChange={(event) => changeStyle(valueOf(event))}
        >
          {stylePresets.map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
      </Row>
      <Row label={t("engine.dev.transition")}>
        <input
          type="checkbox"
          checked={transition}
          data-toyart-dev-tool="transition"
          onChange={(event) => setTransition(checkedOf(event))}
        />
      </Row>
      <Row label={t("engine.dev.physicsDebug")}>
        <input
          type="checkbox"
          checked={physics}
          data-toyart-dev-tool="physicsDebug"
          onChange={(event) => (game.debug.physics = checkedOf(event))}
        />
      </Row>
      <Row label={t("engine.dev.wireframe")}>
        <input
          type="checkbox"
          checked={wireframe}
          data-toyart-dev-tool="wireframe"
          onChange={(event) => (game.debug.wireframe = checkedOf(event))}
        />
      </Row>
      <Row label={t("engine.dev.overlay")}>
        <input
          type="checkbox"
          checked={overlay}
          data-toyart-dev-tool="overlay"
          onChange={(event) => (game.debug.overlay = checkedOf(event))}
        />
      </Row>
      <Row label={t("engine.dev.locale")}>
        <select
          value={locale}
          data-toyart-dev-tool="locale"
          onChange={(event) => ui.localization.setLocale(valueOf(event))}
        >
          {ui.localization.locales.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
      </Row>
      <Row label={t("engine.dev.theme")}>
        <select
          value={theme}
          data-toyart-dev-tool="theme"
          onChange={(event) => game.settings.update({ theme: valueOf(event) })}
        >
          {["style", ...stylePresets].map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
      </Row>
      <Row label={t("engine.dev.gamepadGlyphs")}>
        <select
          value={glyphStyle}
          data-toyart-dev-tool="gamepadGlyphs"
          onChange={(event) =>
            game.settings.update({
              input: { gamepadGlyphs: valueOf(event) as GamepadGlyphStyle },
            })}
        >
          {GLYPH_STYLES.map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
      </Row>
      <Row label={t("engine.dev.netJson")}>
        <input type="checkbox" disabled data-toyart-dev-tool="netJson" />
      </Row>
    </section>
  );
}
