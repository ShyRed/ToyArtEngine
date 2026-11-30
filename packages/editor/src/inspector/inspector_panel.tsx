/** @jsxImportSource preact */
/**
 * The inspector panel (EDT-06, M08 §10.1): the primary selected Entity's authored Components,
 * generated from their schemas (`inspectorModel`), with Add Component (Behaviors first) and a
 * Remove item per Component. Sections carry `data-editor-component`.
 *
 * @module
 */

import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect } from "preact/hooks";
import { setComponentCommand } from "../commands/field_commands.ts";
import { entityByUid } from "../commands/entity_values.ts";
import type { EditorContext } from "../extensions/define_extension.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { NamedFieldView } from "./field_widgets.tsx";
import {
  addableComponents,
  canRemoveComponent,
  inspectedComponents,
  inspectorModel,
} from "./inspector_model.ts";

/** The inspector panel body. */
export function InspectorPanel({ context }: { readonly context: EditorContext }): VNode {
  const { host, session } = context;
  const internals = sessionInternals(session);
  const adding = useSignal(false);
  const search = useSignal("");
  useFieldFocus(context);
  void internals.changes.value;
  const uid = session.selection.primary.value;
  const entity = uid === null ? undefined : entityByUid(host.world, uid);
  if (uid === null || entity === undefined) {
    return <p>Select an Entity with a Stable ID to inspect it.</p>;
  }
  const record = entity as unknown as Record<string, unknown>;
  const registered = host.registry.components();
  const shown = inspectedComponents(registered, record);
  const addable = addableComponents(registered, record, search.value);
  const add = (name: string) => {
    session.commands.run(setComponentCommand(uid, name, {}));
    adding.value = false;
    search.value = "";
  };
  return (
    <div class="tae-inspector">
      <div class="tae-section-title">
        <span>{entity.name?.value ?? uid}</span>
        <code>{uid}</code>
      </div>
      {shown.map((component) => (
        <section key={component.name} class="tae-section" data-editor-component={component.name}>
          <div class="tae-section-title">
            <span title={component.doc}>{component.name}</span>
            {canRemoveComponent(component)
              ? (
                <button
                  type="button"
                  data-editor-action={`editor.removeComponent.${component.name}`}
                  aria-label={`Remove ${component.name}`}
                  onClick={() =>
                    session.commands.run(setComponentCommand(uid, component.name, undefined))}
                >
                  ×
                </button>
              )
              : null}
          </div>
          {inspectorModel(component, internals.extensions.fieldEditors).map((named) => (
            <NamedFieldView
              key={named.name}
              named={named}
              bind={(path) =>
                path}
              uid={uid}
              component={component}
              data={record[component.name] as Record<string, unknown>}
              context={context}
            />
          ))}
        </section>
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
