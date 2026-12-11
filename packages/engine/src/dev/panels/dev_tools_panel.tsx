/** @jsxImportSource preact */
/**
 * The Dev Tools panel (M05 §15.2, DEV-20; an engine tool panel since M22 §12.2, F2): mounted in the
 * Tool Dock or the editor's docks, Studio-themed (M22 §12.4: no inline style), and it pushes no
 * Binding Context. Rows: pause / resume / step 1 (icon buttons with tooltips), a time scale
 * slider 0–4, the Quality Preset, the Style Preset with a "transition 2 s" checkbox, toggles for
 * physics debug, wireframe and the profiler (F3), the locale, the UI Theme and the gamepad Glyph
 * style. The M09 Network section is its own panel since M22 (`network_panel.tsx`, Shift+F2). Every
 * label comes from an `engine.dev.*` String Table key (I15); every control carries
 * `data-toyart-dev-tool="<name>"` for tests. It is mouse-driven, so native `select` elements are
 * fine here (I12 covers Game menus only). Marker attribute `data-toyart-dev-tools` (a
 * `check:bundle` forbidden string).
 *
 * @module
 */

import { QUALITY_LEVELS, type QualityLevel } from "@toyart/render";
import type { StylePresetId } from "@toyart/style";
import type { GamepadGlyphStyle } from "@toyart/ui";
import { useBound, useUi } from "@toyart/ui/preact";
import { useState } from "preact/hooks";
import type { BrowserGame } from "../../game.ts";
import { ToolIconButton, ToolRow as Row } from "./tool_controls.tsx";

/** Quality choices of the panel ("auto" turns the step-down monitor on). */
const QUALITIES: readonly ("auto" | QualityLevel)[] = ["auto", ...QUALITY_LEVELS];
/** Gamepad Glyph styles of the engine defaults. */
const GLYPH_STYLES: readonly GamepadGlyphStyle[] = ["position", "numbered"];
/** Seconds of the Style Preset transition when its checkbox is on. */
const STYLE_TRANSITION_S = 2;

/** Props of {@link DevToolsPanel}. */
export interface DevToolsPanelProps {
  readonly game: BrowserGame;
  /** Style Preset ids offered by the Style and UI Theme selects. */
  readonly stylePresets: readonly string[];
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
    if (value !== "auto") void game.renderer.setQuality(value as QualityLevel);
  };
  const changeStyle = (preset: string) => {
    setStyle(preset);
    const spec = preset as StylePresetId; // Game presets too (unknown: TAE4003)
    if (transition) game.style.transition(spec, { durationS: STYLE_TRANSITION_S });
    else game.style.set(spec);
  };

  return (
    <section
      class="tae-section toy-dev-panel toy-dev-tools"
      data-toyart-dev-tools=""
      aria-label={t("engine.dev.title")}
    >
      <div class="toy-dev-panel__buttons" role="toolbar" aria-label={t("engine.dev.time")}>
        <ToolIconButton
          icon="pause"
          label={t("engine.dev.pause")}
          tool="pause"
          disabled={paused}
          onClick={() => game.time.pause()}
        />
        <ToolIconButton
          icon="play"
          label={t("engine.dev.resume")}
          tool="resume"
          disabled={!paused}
          onClick={() => game.time.resume()}
        />
        <ToolIconButton
          icon="step"
          label={t("engine.dev.step")}
          tool="step"
          onClick={() => game.step(1)}
        />
      </div>
      <Row label={t("engine.dev.timeScale")}>
        <input
          class="tae-field"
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
          class="tae-field"
          value={quality}
          data-toyart-dev-tool="quality"
          onChange={(event) => changeQuality(valueOf(event))}
        >
          {QUALITIES.map((level) => <option key={level} value={level}>{level}</option>)}
        </select>
      </Row>
      <Row label={t("engine.dev.style")}>
        <select
          class="tae-field"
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
          class="tae-field"
          value={locale}
          data-toyart-dev-tool="locale"
          onChange={(event) => ui.localization.setLocale(valueOf(event))}
        >
          {ui.localization.locales.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
      </Row>
      <Row label={t("engine.dev.theme")}>
        <select
          class="tae-field"
          value={theme}
          data-toyart-dev-tool="theme"
          onChange={(event) => game.settings.update({ theme: valueOf(event) })}
        >
          {["style", ...stylePresets].map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
      </Row>
      <Row label={t("engine.dev.gamepadGlyphs")}>
        <select
          class="tae-field"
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
    </section>
  );
}
