/** @jsxImportSource preact */
/**
 * The grass brush settings (REN-38; M21 contract §12.4) the Kit Pieces and Terrain panels show
 * while their brush is in `grass` mode: paint or erase, radius and strength.
 *
 * @module
 */

import type { VNode } from "preact";
import type { EditorContext } from "../extensions/define_extension.ts";
import {
  GRASS_BRUSH_RADIUS,
  GRASS_BRUSH_STRENGTH,
  type GrassBrushMode,
  grassBrushState,
} from "./grass_brush_state.ts";

/** Paint or erase, radius and strength of the grass brush. */
export function GrassBrushFields({ context }: { readonly context: EditorContext }): VNode {
  const state = grassBrushState(context.session);
  const number = (
    label: string,
    range: { readonly min: number; readonly max: number },
    step: number,
    value: number,
    set: (next: number) => void,
  ) => (
    <label class="tae-field">
      <span>{label}</span>
      <input
        type="number"
        aria-label={`Grass ${label.toLowerCase()}`}
        min={range.min}
        max={range.max}
        step={step}
        value={value}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          if (Number.isFinite(next)) set(Math.min(range.max, Math.max(range.min, next)));
        }}
      />
    </label>
  );
  return (
    <fieldset data-editor-grass-brush-fields>
      <legend>Grass</legend>
      {(["paint", "erase"] as const satisfies readonly GrassBrushMode[]).map((mode) => (
        <label key={mode}>
          <input
            type="radio"
            name="toyart-editor-grass-mode"
            data-editor-grass-mode={mode}
            checked={state.mode.value === mode}
            onChange={() =>
              state.mode.value = mode}
          />
          {mode === "paint" ? "Paint grass" : "Erase grass"}
        </label>
      ))}
      {number("Radius", GRASS_BRUSH_RADIUS, 0.25, state.radius.value, (next) => {
        state.radius.value = next;
      })}
      {number("Strength", GRASS_BRUSH_STRENGTH, 0.05, state.strength.value, (next) => {
        state.strength.value = next;
      })}
      <p>Paints the density of the Grass Field under the brush; one stroke is one undo step.</p>
    </fieldset>
  );
}
