/** @jsxImportSource preact */
/**
 * The inspector panel (EDT-06, M08 §10.1; Inspector v2, M22 §9): the selected Entities'
 * Components, generated from their schemas. With several Entities selected it shows the
 * Components all of them have; a field whose values differ shows the mixed state and an edit
 * writes every Entity in one undo step. A search box filters fields (Esc clears); sections
 * collapse; Add Component (Behaviors first) adds to every selected Entity.
 *
 * @module
 */

import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect } from "preact/hooks";
import { compositeCommand } from "../commands/command.ts";
import { commandLabels } from "../commands/command_labels.ts";
import { setComponentCommand } from "../commands/field_commands.ts";
import { entityByUid } from "../commands/entity_values.ts";
import type { EditorContext } from "../extensions/define_extension.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { addableComponents } from "./inspector_model.ts";
import { InspectorSection } from "./inspector_section.tsx";
import { sharedComponents } from "./mixed_values.ts";

/** The inspector panel body. */
export function InspectorPanel({ context }: { readonly context: EditorContext }): VNode {
  const { host, session } = context;
  const internals = sessionInternals(session);
  const adding = useSignal(false);
  const search = useSignal("");
  const query = useSignal("");
  useFieldFocus(context);
  void internals.changes.value;
  const live = session.selection.uids.value.filter((uid) =>
    entityByUid(host.world, uid) !== undefined
  );
  // The primary Entity goes last: its values fill single-value widgets.
  const chosen = session.selection.primary.value;
  const uids = chosen !== null && live.includes(chosen)
    ? [...live.filter((uid) => uid !== chosen), chosen]
    : live;
  const primary = uids.at(-1);
  if (primary === undefined) {
    return <p>Select an Entity with a Stable ID to inspect it.</p>;
  }
  const records = uids.map((uid) =>
    entityByUid(host.world, uid) as unknown as Record<string, unknown>
  );
  const registered = host.registry.components();
  const shown = sharedComponents(registered, records);
  const addable = addableComponents(registered, records.at(-1)!, search.value);
  const add = (name: string) => {
    const make = (uid: string) => setComponentCommand(uid, name, {});
    session.commands.run(
      uids.length === 1 ? make(uids[0]) : compositeCommand(
        `${commandLabels.addComponent(name)} to ${uids.length} Entities`,
        uids.map(make),
      ),
    );
    adding.value = false;
    search.value = "";
  };
  const entity = entityByUid(host.world, primary);
  return (
    <div class="tae-inspector">
      <div class="tae-section-title">
        <span>
          {uids.length === 1 ? entity?.name?.value ?? primary : `${uids.length} Entities`}
        </span>
        <code>{uids.length === 1 ? primary : `${primary} …`}</code>
      </div>
      <input
        type="search"
        class="tae-inspector-search"
        aria-label="Search fields"
        placeholder="Search fields"
        value={query.value}
        onInput={(event) => (query.value = (event.currentTarget as HTMLInputElement).value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || query.value === "") return;
          event.preventDefault();
          event.stopPropagation();
          query.value = "";
        }}
      />
      {shown.map((component) => (
        <InspectorSection
          key={component.name}
          context={context}
          component={component}
          uids={uids}
          records={records}
          query={query.value}
        />
      ))}
      {adding.value
        ? (
          <div class="tae-menu" role="menu" aria-label="Add Component">
            <input
              type="search"
              aria-label="Search Components"
              value={search.value}
              onInput={(event) => (search.value = (event.currentTarget as HTMLInputElement).value)}
            />
            {addable.behaviors.length > 0 ? <strong>Behaviors</strong> : null}
            {[...addable.behaviors, ...addable.components].map((component) => (
              <button
                key={component.name}
                type="button"
                role="menuitem"
                data-editor-action={`editor.addComponent.${component.name}`}
                title={component.doc}
                onClick={() => add(component.name)}
              >
                {component.name}
              </button>
            ))}
            <button type="button" onClick={() => (adding.value = false)}>Cancel</button>
          </div>
        )
        : (
          <button
            type="button"
            data-editor-action="editor.addComponent"
            onClick={() => (adding.value = true)}
          >
            Add Component
          </button>
        )}
    </div>
  );
}

/** Scrolls the inspector to the field a Problem asked for (`ui.focusField`) and focuses it. */
function useFieldFocus(context: EditorContext): void {
  const internals = sessionInternals(context.session);
  const target = internals.ui.focusField.value;
  useEffect(() => {
    if (target === null) return;
    internals.ui.focusField.value = null;
    const root = context.host.container?.ownerDocument;
    const section = root?.querySelector<HTMLElement>(
      `[data-editor-component="${CSS.escape(target.component)}"]`,
    );
    const field = target.path === ""
      ? null
      : section?.querySelector<HTMLElement>(`[data-editor-field="${CSS.escape(target.path)}"]`);
    const element = field ?? section;
    element?.scrollIntoView({ block: "nearest" });
    element?.querySelector<HTMLElement>("input, select, textarea, button")?.focus();
  }, [target]);
}
