/** @jsxImportSource preact */
/**
 * The hierarchy panel (EDT-05, M08 §9): a virtualised tree over {@link hierarchyRows}. Click
 * selects (Shift adds, Ctrl toggles), double-click renames, drag and drop reorders (onto the upper
 * half of a root row) or reparents (onto the lower half), Alt+drop unparents. Rows carry
 * `data-editor-uid`.
 *
 * @module
 */

import { useSignal } from "@preact/signals";
import type { VNode } from "preact";
import { useEffect, useState } from "preact/hooks";
import { renameCommand, reparentCommand } from "../commands/entity_commands.ts";
import { reorderCommand } from "../commands/document_commands.ts";
import type { EditorContext } from "../extensions/define_extension.ts";
import { applyClick, clickMode } from "../selection/selection.ts";
import { sessionInternals } from "../session/editor_state.ts";
import { onWorkingDocumentChange, workingDocument } from "../session/working_document.ts";
import { HIERARCHY_ROW_PX, hierarchyRows, visibleRange } from "./hierarchy_model.ts";

/** The hierarchy panel body. */
export function HierarchyPanel({ context }: { readonly context: EditorContext }): VNode {
  const { host, session } = context;
  const internals = sessionInternals(session);
  const search = useSignal("");
  const expanded = useSignal<ReadonlySet<string>>(new Set());
  const collapsed = useSignal<ReadonlySet<string>>(new Set());
  const scroll = useSignal({ top: 0, height: 400 });
  const [version, setVersion] = useState(0);
  useEffect(() => onWorkingDocumentChange(host.world, () => setVersion((v) => v + 1)), [
    host.world,
  ]);
  // Reading these signals re-renders the panel after every command, load and mode change.
  void internals.changes.value;
  void version;
  const list = hierarchyRows(host.world, {
    order: workingDocument(host.world).order,
    expanded: expanded.value,
    collapsed: collapsed.value,
    search: search.value,
  });
  const selected = new Set(session.selection.uids.value);
  const range = visibleRange(scroll.value.top, scroll.value.height, list.length);
  const toggle = (uid: string, instance: boolean, open: boolean) => {
    const target = instance ? expanded : collapsed;
    const next = new Set(target.value);
    if (instance === open) next.add(uid);
    else next.delete(uid);
    target.value = next;
  };
  const drop = (event: DragEvent, targetUid: string, depth: number) => {
    event.preventDefault();
    const uid = event.dataTransfer?.getData("text/plain");
    if (uid === undefined || uid === "" || uid === targetUid) return;
    const element = event.currentTarget as HTMLElement;
    const rect = element.getBoundingClientRect();
    const upper = event.clientY < rect.top + rect.height / 2;
    if (event.altKey) {
      session.commands.run(reparentCommand(uid, null));
    } else if (upper && depth === 0) {
      const order = workingDocument(host.world).order;
      if (order.includes(uid)) session.commands.run(reorderCommand(uid, order.indexOf(targetUid)));
    } else {
      session.commands.run(reparentCommand(uid, targetUid));
    }
  };
  return (
    <div class="tae-hierarchy" style="display:flex;flex-direction:column;height:100%">
      <input
        type="search"
        aria-label="Search Entities (name, Stable ID or c:component)"
        placeholder="Search (c:component)"
        value={search.value}
        onInput={(event) => (search.value = (event.currentTarget as HTMLInputElement).value)}
      />
      <div
        class="tae-tree"
        role="tree"
        aria-label="Entities"
        onScroll={(event) => {
          const element = event.currentTarget as HTMLElement;
          scroll.value = { top: element.scrollTop, height: element.clientHeight };
        }}
      >
        <div style={`height:${list.length * HIERARCHY_ROW_PX}px;position:relative`}>
          {list.slice(range.start, range.end).map((row, offset) => {
            const index = range.start + offset;
            const uid = row.uid;
            return (
              <div
                key={uid ?? `#${row.entity.id}`}
                class="tae-row"
                role="treeitem"
                data-editor-uid={uid ?? undefined}
                data-match={row.match ? "true" : undefined}
                aria-selected={uid !== null && selected.has(uid)}
                aria-disabled={uid === null ? true : undefined}
                aria-expanded={row.hasChildren ? row.expanded : undefined}
                style={`top:${index * HIERARCHY_ROW_PX}px;padding-left:${4 + row.depth * 12}px`}
                draggable={uid !== null}
                onDragStart={(event) =>
                  uid !== null && event.dataTransfer?.setData("text/plain", uid)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => uid !== null && drop(event, uid, row.depth)}
                onClick={(event) => {
                  if (uid === null) return;
                  applyClick(session.selection, uid, clickMode(event));
                }}
                onDblClick={async () => {
                  if (uid === null || row.readOnlyName) return;
                  const name = await internals.prompt("Rename", row.label);
                  if (name !== null && name !== "") session.commands.run(renameCommand(uid, name));
                }}
              >
                {row.hasChildren
                  ? (
                    <button
                      type="button"
                      aria-label={row.expanded ? `Collapse ${row.label}` : `Expand ${row.label}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        if (uid !== null) toggle(uid, row.instance, !row.expanded);
                      }}
                    >
                      {row.expanded ? "▾" : "▸"}
                    </button>
                  )
                  : <span style="width:18px" />}
                <span>{row.instance ? `◆ ${row.label}` : row.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
