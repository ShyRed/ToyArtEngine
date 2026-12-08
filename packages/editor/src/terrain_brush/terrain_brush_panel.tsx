/** @jsxImportSource preact */
/**
 * The "Terrain" panel (EDT-10, M13 contract §16.1, left dock): the Terrain brush's mode, radius,
 * strength and paint material (the names of the Chunk under the cursor), the TAE9613 notice, and
 * the reminder that brush strokes have no undo. Choosing a mode also activates the brush.
 *
 * @module
 */

import type { VNode } from "preact";
import type { EditorContext, EditorPanel } from "../extensions/define_extension.ts";
import { sessionInternals } from "../session/editor_state.ts";
import {
  TERRAIN_BRUSH_HEIGHT_STRENGTH,
  TERRAIN_BRUSH_MODES,
  TERRAIN_BRUSH_PERCENT_STRENGTH,
  TERRAIN_BRUSH_RADIUS,
  type TerrainBrushMode,
  type TerrainBrushState,
  terrainBrushState,
  usesHeightStrength,
} from "./terrain_brush_state.ts";
import { TERRAIN_BRUSH_TOOL } from "./terrain_brush_tool.ts";
import { GrassBrushFields } from "../grass_brush/grass_brush_panel.tsx";

/** Panel labels of the modes. */
const MODE_LABELS: Readonly<Record<TerrainBrushMode, string>> = {
  raise: "Raise",
  lower: "Lower",
  smooth: "Smooth",
  flatten: "Flatten",
  paint: "Paint",
};

/** What the panel says about undo (§16.1). */
export const TERRAIN_NO_UNDO_NOTE =
  "Brush strokes change the Game World on the server, not the Level document: they cannot be undone.";

/** The material names offered: the Chunk's under the cursor (empty without terrain there). */
export function terrainMaterialChoices(context: EditorContext): readonly string[] {
  const seam = context.host.openWorld;
  const hover = terrainBrushState(context.session).hover.value;
  if (seam === undefined || hover === null) return [];
  return seam.materialsAt(hover.x, hover.z);
}

/** The strength slider of the current mode (none for paint). */
function StrengthField({ state }: { readonly state: TerrainBrushState }): VNode | null {
  const mode = state.mode.value;
  if (mode === "paint") return null;
  const height = usesHeightStrength(mode);
  const range = height ? TERRAIN_BRUSH_HEIGHT_STRENGTH : TERRAIN_BRUSH_PERCENT_STRENGTH;
  const value = height ? state.heightStrength.value : state.percentStrength.value;
  const set = (next: number) => {
    if (!Number.isFinite(next)) return;
    const clamped = Math.min(range.max, Math.max(range.min, next));
    if (height) state.heightStrength.value = clamped;
    else state.percentStrength.value = clamped;
  };
  return (
    <label class="tae-field">
      <span>{height ? "Strength (m)" : "Strength (%)"}</span>
      <input
        type="range"
        aria-label="Strength"
        data-editor-terrain-strength={value}
        min={range.min}
        max={range.max}
        step={height ? 0.05 : 5}
        value={value}
        onInput={(event) => set(Number(event.currentTarget.value))}
      />
      <output>{height ? value.toFixed(2) : `${Math.round(value)} %`}</output>
    </label>
  );
}

/** The material dropdown of paint. */
function MaterialField(
  { context, state }: { readonly context: EditorContext; readonly state: TerrainBrushState },
): VNode | null {
  if (state.mode.value !== "paint") return null;
  const materials = terrainMaterialChoices(context);
  const chosen = state.material.value;
  return (
    <label class="tae-field">
      <span>Material</span>
      <select
        aria-label="Material"
        value={chosen}
        onChange={(event) => state.material.value = event.currentTarget.value}
      >
        {chosen !== "" && !materials.includes(chosen)
          ? <option value={chosen}>{chosen}</option>
          : null}
        {chosen === "" ? <option value="">(choose)</option> : null}
        {materials.map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
    </label>
  );
}

/** The panel body. */
export function TerrainBrushView({ context }: { readonly context: EditorContext }): VNode {
  const internals = sessionInternals(context.session);
  const state = terrainBrushState(context.session);
  const active = internals.ui.extensionTool.value === TERRAIN_BRUSH_TOOL.name;
  const choose = (mode: TerrainBrushMode | "grass") => {
    state.grass.value = mode === "grass";
    if (mode !== "grass") state.mode.value = mode;
    internals.ui.extensionTool.value = TERRAIN_BRUSH_TOOL.name;
  };
  const grass = state.grass.value;
  const notice = state.notice.value;
  return (
    <section aria-label="Terrain">
      <p>{active ? "Terrain brush active" : "Terrain brush off"} (T). Drag over the terrain.</p>
      {notice === null ? null : <p role="status" data-editor-code="TAE9613">{notice}</p>}
      <fieldset>
        <legend>Mode</legend>
        {TERRAIN_BRUSH_MODES.map((mode) => (
          <label key={mode}>
            <input
              type="radio"
              name="toyart-editor-terrain-mode"
              data-editor-terrain-mode={mode}
              checked={!grass && state.mode.value === mode}
              onChange={() => choose(mode)}
            />
            {MODE_LABELS[mode]}
          </label>
        ))}
        <label>
          <input
            type="radio"
            name="toyart-editor-terrain-mode"
            data-editor-terrain-mode="grass"
            checked={grass}
            onChange={() => choose("grass")}
          />
          Grass
        </label>
      </fieldset>
      {grass ? <GrassBrushFields context={context} /> : null}
      <label class="tae-field">
        <span>Radius (m)</span>
        <input
          type="range"
          aria-label="Radius"
          data-editor-terrain-radius={state.radius.value}
          min={TERRAIN_BRUSH_RADIUS.min}
          max={TERRAIN_BRUSH_RADIUS.max}
          step={1}
          value={state.radius.value}
          onInput={(event) => {
            const next = Number(event.currentTarget.value);
            if (Number.isFinite(next)) {
              state.radius.value = Math.min(
                TERRAIN_BRUSH_RADIUS.max,
                Math.max(TERRAIN_BRUSH_RADIUS.min, next),
              );
            }
          }}
        />
        <output>{state.radius.value}</output>
      </label>
      <StrengthField state={state} />
      <MaterialField context={context} state={state} />
      <p data-editor-terrain-note="noUndo">{TERRAIN_NO_UNDO_NOTE}</p>
    </section>
  );
}

/** The "Terrain" panel. */
export const TERRAIN_PANEL: EditorPanel = {
  name: "terrain",
  title: "Terrain",
  dock: "left",
  render: (context) => <TerrainBrushView context={context} />,
};
