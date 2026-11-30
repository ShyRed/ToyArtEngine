/** @jsxImportSource preact */
/**
 * The name prompt of "Create Prefab from selection" (EDT-08, M08 §11).
 *
 * @module
 */

import type { VNode } from "preact";
import { useState } from "preact/hooks";
import type { ContentContext } from "../save/seams.ts";
import { prefabNameProblem } from "./create_prefab.ts";
import { createPrefabFromCurrentSelection } from "./prefab_actions.tsx";

/** Asks for the Prefab name, then creates the Prefab; `onDone` closes the dialog. */
export function CreatePrefabDialog(props: {
  readonly context: ContentContext;
  readonly onDone: () => void;
}): VNode {
  const [name, setName] = useState("");
  const problem = prefabNameProblem(name);
  const count = props.context.session.selection.uids.value.length;
  return (
    <div class="toyart-editor-dialog" role="dialog" aria-modal="true" data-editor-dialog="prompt">
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (problem !== null || count === 0) {
            return;
          }
          await createPrefabFromCurrentSelection(props.context, name);
          props.onDone();
        }}
      >
        <label>
          Prefab name for {count} selected {count === 1 ? "Entity" : "Entities"}
          <input
            type="text"
            value={name}
            placeholder="toy-crate"
            aria-invalid={name !== "" && problem !== null}
            onInput={(event) =>
              setName(event.currentTarget.value.trim())}
          />
        </label>
        {name !== "" && problem !== null && <p role="alert">{problem}</p>}
        <button type="submit" disabled={problem !== null || count === 0}>Create Prefab</button>
        <button type="button" onClick={props.onDone}>Cancel</button>
      </form>
    </div>
  );
}
