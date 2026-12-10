/** @jsxImportSource preact */
/**
 * One inspector section (EDT-30, M22 §9): a header button with the Component's icon and name
 * that collapses the section (remembered per Component name in the Workspace State), a reset
 * action that writes the Component's defaults and the remove action, both on every inspected
 * Entity in one undo step. While searching, only matching fields show and a section without a
 * match hides. Sections carry `data-editor-component`.
 *
 * @module
 */

import type { RegisteredComponent } from "@toyart/core";
import type { VNode } from "preact";
import { compositeCommand, type EditorCommand } from "../commands/command.ts";
import { commandLabels } from "../commands/command_labels.ts";
import { setComponentCommand } from "../commands/field_commands.ts";
import type { EditorContext } from "../extensions/define_extension.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { Icon } from "../ui/icon.tsx";
import { IconButton } from "../ui/icon_button.tsx";
import { componentIcon } from "./component_icons.ts";
import { NamedFieldView } from "./field_widgets.tsx";
import { canRemoveComponent, inspectorModel } from "./inspector_model.ts";
import { filterWidgets } from "./inspector_search.ts";
import { relabelled } from "./mixed_values.ts";

/** Props of {@link InspectorSection}. */
export interface InspectorSectionProps {
  readonly context: EditorContext;
  readonly component: RegisteredComponent;
  /** Every inspected Entity; the last one is the primary. */
  readonly uids: readonly string[];
  /** Their records, parallel to `uids`. */
  readonly records: readonly Readonly<Record<string, unknown>>[];
  readonly query: string;
}

/** A command on every Entity: the single command for one, a labelled composite for several. */
function onEvery(
  uids: readonly string[],
  label: string,
  make: (uid: string) => EditorCommand,
): EditorCommand {
  return uids.length === 1
    ? relabelled(make(uids[0]), label)
    : compositeCommand(label, uids.map(make));
}

/** One Component's section. */
export function InspectorSection(props: InspectorSectionProps): VNode | null {
  const { context, component, uids, records, query } = props;
  const internals = sessionInternals(context.session);
  const widgets = filterWidgets(
    inspectorModel(component, internals.extensions.fieldEditors),
    query,
  );
  const searching = query.trim() !== "";
  if (searching && widgets.length === 0) return null;
  const collapsed = !searching &&
    internals.workspace.state.value.collapsedSections.includes(component.name);
  const name = component.name;
  const primary = uids.length - 1;
  const datas = records.map((record) => record[name] as Record<string, unknown>);
  const run = (command: EditorCommand) => context.session.commands.run(command);
  return (
    <section class="tae-section" data-editor-component={name} data-collapsed={String(collapsed)}>
      <div class="tae-section-title">
        <button
          type="button"
          class="tae-section-header"
          aria-expanded={!collapsed}
          title={component.doc}
          onClick={() =>
            internals.workspace.setSectionCollapsed(name, !collapsed)}
        >
          <Icon name={collapsed ? "chevron-right" : "chevron-down"} />
          <Icon name={componentIcon(name)} />
          <span>{name}</span>
        </button>
        <IconButton
          icon="rotate-ccw"
          label={`Reset ${name}`}
          onClick={() =>
            run(onEvery(uids, `Reset ${name}`, (uid) =>
              setComponentCommand(uid, name, {})))}
        />
        {canRemoveComponent(component)
          ? (
            <IconButton
              icon="x"
              label={`Remove ${name}`}
              action={`editor.removeComponent.${name}`}
              onClick={() =>
                run(
                  onEvery(
                    uids,
                    uids.length === 1
                      ? commandLabels.removeComponent(name)
                      : `${commandLabels.removeComponent(name)} from ${uids.length} Entities`,
                    (uid) => setComponentCommand(uid, name, undefined),
                  ),
                )}
            />
          )
          : null}
      </div>
      {collapsed ? null : widgets.map((named) => (
        <NamedFieldView
          key={named.name}
          named={named}
          bind={(path) => path}
          uid={uids[primary]}
          uids={uids}
          component={component}
          data={datas[primary]}
          datas={datas}
          context={context}
        />
      ))}
    </section>
  );
}
