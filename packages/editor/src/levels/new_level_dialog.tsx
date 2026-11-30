/** @jsxImportSource preact */
/**
 * The New-Level dialog (EDT-24, M08 §13.2): name, Perspective and Preset Blend; creates the Level
 * with revision null and reports the outcome.
 *
 * @module
 */

import type { Perspective } from "@toyart/core";
import type { VNode } from "preact";
import { useState } from "preact/hooks";
import type { ContentState } from "../save/content_state.ts";
import { SHIPPED_PRESET_IDS } from "../style_panel/style_model.ts";
import { createLevel, type LevelOperationOutcome } from "./level_management.ts";
import { levelNameProblem, NEW_LEVEL_PERSPECTIVES, newLevelDocument } from "./new_level.ts";

/** The dialog; `onDone` gets the outcome of the create (null when cancelled). */
export function NewLevelDialog(props: {
  readonly state: ContentState;
  readonly onDone: (outcome: LevelOperationOutcome | null) => void;
}): VNode {
  const [name, setName] = useState("");
  const [perspective, setPerspective] = useState<Perspective>("topDown");
  const [blend, setBlend] = useState<Record<string, number>>({ [SHIPPED_PRESET_IDS[0]]: 1 });
  const [busy, setBusy] = useState(false);
  const problem = levelNameProblem(name);
  const documents = props.state.documents;
  const create = async () => {
    if (problem !== null || documents === null) return;
    setBusy(true);
    const document = newLevelDocument(
      { name, perspective, blend },
      props.state.context.host.registry,
    );
    const outcome = await createLevel(documents, document);
    setBusy(false);
    props.onDone(outcome);
  };
  return (
    <div
      class="toyart-editor-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="toyart-editor-new-level-title"
      data-editor-dialog="newLevel"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <h2 id="toyart-editor-new-level-title">New Level</h2>
        <label>
          Name
          <input
            type="text"
            value={name}
            placeholder="toy-yard"
            aria-invalid={name !== "" && problem !== null}
            onInput={(event) => setName(event.currentTarget.value.trim())}
          />
        </label>
        {name !== "" && problem !== null && <p role="alert">{problem}</p>}
        <label>
          Perspective
          <select
            value={perspective}
            onChange={(event) => setPerspective(event.currentTarget.value as Perspective)}
          >
            {NEW_LEVEL_PERSPECTIVES.map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>Preset Blend</legend>
          {SHIPPED_PRESET_IDS.map((id) => (
            <label key={id}>
              {id}
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={blend[id] ?? 0}
                onInput={(event) => setBlend({ ...blend, [id]: Number(event.currentTarget.value) })}
              />
            </label>
          ))}
        </fieldset>
        <div class="toyart-editor-dialog-actions">
          <button
            type="submit"
            data-editor-action="editor.newLevelCreate"
            disabled={busy || problem !== null || documents === null}
          >
            Create
          </button>
          <button type="button" onClick={() => props.onDone(null)}>Cancel</button>
        </div>
      </form>
    </div>
  );
}
