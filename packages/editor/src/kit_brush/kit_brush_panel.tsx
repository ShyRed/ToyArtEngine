/** @jsxImportSource preact */
/**
 * The "Kit Pieces" panel (EDT-09, M11 contract §13.1, left dock): the Kit Sets
 * (`recipes.list({ generator: "kitPiece" })`), paint or erase, the piece override, the rotation
 * and the height layer of the Kit brush, and its `grass` mode (M21 §12.4). Choosing a Kit Set also
 * activates the brush.
 *
 * @module
 */

import type { VNode } from "preact";
import { KIT_PIECE_KINDS, type KitPieceKind } from "@toyart/procgen";
import type { EditorContext, EditorPanel } from "../extensions/define_extension.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { kitBrushState, kitSetNames } from "./kit_brush_state.ts";
import { KIT_BRUSH_TOOL } from "./kit_brush_tool.ts";
import { GrassBrushFields } from "../grass_brush/grass_brush_panel.tsx";

/** Panel labels of the modes. */
const MODE_LABELS = { paint: "Paint", erase: "Erase", grass: "Grass" } as const;

/** The panel body. */
function KitPiecesView({ context }: { readonly context: EditorContext }): VNode {
  const internals = sessionInternals(context.session);
  const state = kitBrushState(context.session);
  void internals.changes.value; // re-read the Kit Sets after reloads
  const kits = kitSetNames(context.host.world);
  const active = internals.ui.extensionTool.value === KIT_BRUSH_TOOL.name;
  const choose = (kit: string) => {
    state.kit.value = kit;
    internals.ui.extensionTool.value = KIT_BRUSH_TOOL.name;
  };
  return (
    <section aria-label="Kit Pieces">
      <p>
        {active ? "Kit brush active" : "Kit brush off"}{" "}
        (B). Alt erases, R rotates, [ ] change the layer.
      </p>
      <ul class="toyart-editor-list" aria-label="Kit Sets">
        {kits.map((kit) => (
          <li key={kit}>
            <button
              type="button"
              data-editor-kit={kit}
              aria-pressed={state.kit.value === kit}
              onClick={() => choose(kit)}
            >
              {kit}
            </button>
          </li>
        ))}
      </ul>
      {kits.length === 0 ? <p>No Kit Sets: add a kitPiece Generator Preset.</p> : null}
      <fieldset>
        <legend>Mode</legend>
        {(["paint", "erase", "grass"] as const).map((mode) => (
          <label key={mode}>
            <input
              type="radio"
              name="toyart-editor-kit-mode"
              data-editor-kit-mode={mode}
              checked={state.mode.value === mode}
              onChange={() => {
                state.mode.value = mode;
                if (mode === "grass") internals.ui.extensionTool.value = KIT_BRUSH_TOOL.name;
              }}
            />
            {MODE_LABELS[mode]}
          </label>
        ))}
      </fieldset>
      {state.mode.value === "grass" ? <GrassBrushFields context={context} /> : null}
      <label class="tae-field">
        <span>Piece</span>
        <select
          aria-label="Piece"
          value={state.piece.value}
          onChange={(event) =>
            state.piece.value = event.currentTarget.value as "auto" | KitPieceKind}
        >
          <option value="auto">auto</option>
          {KIT_PIECE_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
        </select>
      </label>
      <div class="tae-field">
        <span>Rotation</span>
        <button
          type="button"
          aria-label="Rotate a quarter turn"
          data-editor-kit-rotation={state.rotation.value}
          onClick={() => state.rotation.value = (state.rotation.peek() + 1) % 4}
        >
          {state.rotation.value * 90}°
        </button>
      </div>
      <div class="tae-field">
        <span>Layer</span>
        <span class="tae-vector">
          <button
            type="button"
            aria-label="Layer down"
            onClick={() => state.layer.value = state.layer.peek() - 1}
          >
            [
          </button>
          <output aria-label="Height layer" data-editor-kit-layer={state.layer.value}>
            {state.layer.value}
          </output>
          <button
            type="button"
            aria-label="Layer up"
            onClick={() => state.layer.value = state.layer.peek() + 1}
          >
            ]
          </button>
        </span>
      </div>
    </section>
  );
}

/** The "Kit Pieces" panel. */
export const KIT_PIECES_PANEL: EditorPanel = {
  name: "kitPieces",
  title: "Kit Pieces",
  dock: "left",
  render: (context) => <KitPiecesView context={context} />,
};
