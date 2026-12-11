/** @jsxImportSource preact */
/**
 * The style panel (EDT-16, M08 §15.1): Preset Blend sliders and overrides of the Level's Style,
 * applied live and recorded as one `setLevelSettingsCommand` gesture per drag; side-by-side
 * compare captures; "Save as Style Preset".
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import { resolveStyleSpec, type StyleOverride, type StyleSpec } from "@toyart/style";
import type { VNode } from "preact";
import { useRef, useState } from "preact/hooks";
import { workingSettings } from "../levels/level_settings_panel.tsx";
import { contentStateOf } from "../save/content_state.ts";
import { contentTools } from "../save/content_tools.ts";
import type { ContentContext, ContentPanel } from "../save/seams.ts";
import {
  blendOf,
  compareStyles,
  overridesOf,
  presetNameProblem,
  saveStylePreset,
  sliderPresetIds,
  stylePresetDocument,
  styleSpecOf,
  withWeight,
} from "./style_model.ts";

function StyleView(props: { readonly context: ContentContext }): VNode {
  const { context } = props;
  const state = contentStateOf(context);
  const current = workingSettings(context).style;
  const weights = blendOf(current);
  const overrides = overridesOf(current);
  const gesture = useRef<{ end(): void; cancel(): void } | null>(null);
  const [overridesText, setOverridesText] = useState(JSON.stringify(overrides, null, 2));
  const [overridesProblem, setOverridesProblem] = useState<string | null>(null);
  const [captures, setCaptures] = useState<readonly { label: string; url: string }[]>([]);
  const [presetName, setPresetName] = useState("");

  const applyStyle = (spec: StyleSpec | null) => {
    if (spec === null) return;
    context.host.style.set(spec);
    context.session.commands.run(contentTools().setLevelSettingsCommand({ style: spec }));
  };
  const startGesture = () => {
    gesture.current ??= context.session.commands.beginGesture(commandLabels.changeStyle());
  };
  const endGesture = () => {
    gesture.current?.end();
    gesture.current = null;
  };
  const compare = async () => {
    const renderer = context.host.renderer;
    const spec = styleSpecOf(weights, overrides);
    if (renderer.capture === undefined || spec === null) return;
    const results = await compareStyles({
      style: context.host.style,
      capture: () => renderer.capture!({ width: 192, height: 108, editor: false }),
      presetIds: sliderPresetIds(weights),
      blend: spec,
      current: current ?? spec,
    });
    for (const old of captures) URL.revokeObjectURL(old.url);
    setCaptures(results.map((result) => ({
      label: result.label,
      url: URL.createObjectURL(result.image),
    })));
  };
  const savePreset = async () => {
    const spec = styleSpecOf(weights, overrides);
    if (state.documents === null || spec === null || presetNameProblem(presetName) !== null) return;
    const document = stylePresetDocument(presetName, resolveStyleSpec(spec));
    const result = await saveStylePreset(state.documents, document, null);
    state.save.toast(result.ok ? `Saved ${document.id}` : `TAE9603 ${document.id} already exists.`);
  };

  return (
    <section aria-label="Style">
      <fieldset>
        <legend>Preset Blend</legend>
        {sliderPresetIds(weights).map((id) => (
          <label key={id}>
            {id}
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={weights[id] ?? 0}
              onPointerDown={startGesture}
              onInput={(event) => {
                startGesture();
                applyStyle(
                  styleSpecOf(
                    withWeight(weights, id, Number(event.currentTarget.value)),
                    overrides,
                  ),
                );
              }}
              onChange={endGesture}
            />
          </label>
        ))}
      </fieldset>
      <label>
        Overrides (JSON list of Style overrides)
        <textarea
          rows={6}
          value={overridesText}
          aria-invalid={overridesProblem !== null}
          onInput={(event) => setOverridesText(event.currentTarget.value)}
          onChange={() => {
            try {
              const parsed = JSON.parse(overridesText) as StyleOverride[];
              setOverridesProblem(null);
              applyStyle(styleSpecOf(weights, Array.isArray(parsed) ? parsed : [parsed]));
            } catch (error) {
              setOverridesProblem(error instanceof Error ? error.message : String(error));
            }
          }}
        />
      </label>
      {overridesProblem !== null && <p role="alert">{overridesProblem}</p>}
      <button
        type="button"
        data-editor-action="editor.compareStyles"
        onClick={() => void compare()}
      >
        Compare
      </button>
      <div class="toyart-editor-compare">
        {captures.map((capture) => (
          <figure key={capture.label}>
            <img src={capture.url} alt={`The view with ${capture.label}`} />
            <figcaption>{capture.label}</figcaption>
          </figure>
        ))}
      </div>
      <label>
        Save as Style Preset
        <input
          type="text"
          value={presetName}
          placeholder="warm-yard"
          onInput={(event) => setPresetName(event.currentTarget.value.trim())}
        />
      </label>
      <button
        type="button"
        data-editor-action="editor.saveStylePreset"
        disabled={state.documents === null || presetNameProblem(presetName) !== null}
        onClick={() => void savePreset()}
      >
        Save preset
      </button>
    </section>
  );
}

/** The style panel (right dock). */
export const STYLE_PANEL: ContentPanel = {
  name: "style",
  title: "Style",
  dock: "right",
  render: (context) => <StyleView context={context} />,
};
