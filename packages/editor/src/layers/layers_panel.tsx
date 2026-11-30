/**
 * The Layers panel (EDT-25, M08 §15.3): side-scroller depth layers L0-L6 with their depth, the
 * active layer, lock and hide, and the game camera preview. Only shown for `sideScroller` Levels.
 *
 * @module
 */

import type { VNode } from "preact";
import { useEffect, useState } from "preact/hooks";
import { workingSettings } from "../levels/level_settings_panel.tsx";
import { contentStateOf } from "../save/content_state.ts";
import type { ContentContext, ContentPanel } from "../save/seams.ts";
import { LAYER_DEPTHS } from "./layer_depths.ts";
import { applyLayerVisibility } from "./layer_tools.ts";

/** The session's optional seam that previews the game camera framing while editing. */
type PreviewSeam = { previewGameCamera?(on: boolean): void };

function LayersView(props: { readonly context: ContentContext }): VNode {
  const { context } = props;
  const layers = contentStateOf(context).layers;
  const sideScroller = workingSettings(context).perspective === "sideScroller";
  const [preview, setPreview] = useState(false);
  const active = layers.active.value;
  const locked = layers.locked.value;
  const hidden = layers.hidden.value;
  useEffect(() => {
    applyLayerVisibility(context.host.renderer, context.host.world, layers, sideScroller);
    return () => applyLayerVisibility(context.host.renderer, context.host.world, layers, false);
  }, [locked, hidden, sideScroller]);
  if (!sideScroller) {
    return (
      <section data-editor-panel="layers" aria-label="Layers">
        <p>Depth layers are available in side-scroller Levels.</p>
      </section>
    );
  }
  return (
    <section data-editor-panel="layers" aria-label="Layers">
      <table>
        <thead>
          <tr>
            <th scope="col">Layer</th>
            <th scope="col">Depth (m)</th>
            <th scope="col">Active</th>
            <th scope="col">Lock</th>
            <th scope="col">Hide</th>
          </tr>
        </thead>
        <tbody>
          {LAYER_DEPTHS.map((depth, layer) => (
            <tr key={layer}>
              <th scope="row">L{layer}</th>
              <td>{depth}</td>
              <td>
                <input
                  type="radio"
                  name="toyart-editor-active-layer"
                  aria-label={`Make L${layer} active`}
                  checked={active === layer}
                  onChange={() => layers.setActive(layer)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Lock L${layer}`}
                  checked={locked.has(layer)}
                  onChange={() => layers.toggleLocked(layer)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Hide L${layer}`}
                  checked={hidden.has(layer)}
                  onChange={() => layers.toggleHidden(layer)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <label>
        <input
          type="checkbox"
          checked={preview}
          onChange={() => {
            setPreview(!preview);
            (context.session as PreviewSeam).previewGameCamera?.(!preview);
          }}
        />
        Preview the game camera
      </label>
    </section>
  );
}

/** The Layers panel (left dock). */
export const LAYERS_PANEL: ContentPanel = {
  name: "layers",
  title: "Layers",
  dock: "left",
  render: (context) => <LayersView context={context} />,
};
