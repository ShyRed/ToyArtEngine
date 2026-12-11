/** @jsxImportSource preact */
/**
 * Inspector widgets for nested data (M08 §10.1): registered field editors, lists (add and remove
 * items), records and variants (the tag picks the case's fields).
 *
 * @module
 */

import { createData } from "@toyart/core";
import type { VNode } from "preact";
import { joinFieldPath } from "../commands/field_path.ts";
import { sessionInternals } from "../session/editor_state.ts";
import {
  commit,
  commitEach,
  defAt,
  defaultOf,
  type FieldProps,
  targetDatas,
} from "./field_edit.tsx";
import { FieldView, NamedFieldView } from "./field_widgets.tsx";
import { ITEM_PATH } from "./inspector_model.ts";
import { isMixed, withItem, withoutItem } from "./mixed_values.ts";

/** A registered field editor. */
export function CustomField(
  props: FieldProps & { readonly path: string; readonly value: unknown; readonly name: string },
): VNode {
  const editor = [...sessionInternals(props.context.session).extensions.fieldEditors.values()].find(
    (candidate) => candidate.name === props.name,
  );
  if (editor === undefined) return <span>{props.name}</span>;
  return editor.render({
    value: props.value,
    onChange: (value) => void commit(props, props.path, value),
    context: props.context,
    uid: props.uid,
    data: props.data,
  });
}

/** Lists, records and variants. */
export function CollectionField(
  props: FieldProps & { readonly path: string; readonly value: unknown },
): VNode {
  const { widget, path, value } = props;
  const def = defAt(props, path);
  if (widget.kind === "variant") {
    const record = (value ?? {}) as Record<string, unknown>;
    const tag = String(record[widget.tag] ?? "");
    const cases = Object.keys(widget.cases);
    return (
      <fieldset class="tae-nested" data-editor-field={path}>
        <legend>{props.label}</legend>
        <select
          aria-label={`${props.label} ${widget.tag}`}
          value={tag}
          onChange={(event) => {
            const name = (event.currentTarget as HTMLSelectElement).value;
            if (def?.kind !== "variant") return;
            commit(props, path, { ...createData(def.cases[name], {}), [widget.tag]: name });
          }}
        >
          {cases.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        {(widget.cases[tag] ?? []).map((named) => (
          <NamedFieldView key={named.name} {...props} named={named} />
        ))}
      </fieldset>
    );
  }
  const template = `${widget.path}${ITEM_PATH}`;
  const item = widget.kind === "list"
    ? widget.item
    : widget.kind === "record"
    ? widget.value
    : widget;
  const entries: [string, string][] = widget.kind === "list"
    ? (Array.isArray(value) ? value : []).map((_, index) => [String(index), `${path}[${index}]`])
    : Object.keys((value ?? {}) as object).map((key) => [key, joinFieldPath(path, key)]);
  const itemDef = def?.kind === "list" ? def.item : def?.kind === "record" ? def.value : null;
  const datas = targetDatas(props);
  // The Entities' lists differ: their items show the primary's, and removing by index would drop
  // different items per Entity, so removal waits until the lists agree (M22 §9).
  const mixed = widget.kind === "list" && datas.length > 1 && isMixed(datas, path);
  return (
    <fieldset
      class="tae-nested"
      data-editor-field={path}
      data-mixed={mixed ? "true" : undefined}
    >
      <legend>{mixed ? `${props.label} (mixed)` : props.label}</legend>
      {entries.map(([key, concrete]) => (
        <div key={key} class="tae-vector">
          <FieldView
            {...props}
            widget={item}
            label={key}
            bind={(
              p,
            ) => (p.startsWith(template) ? concrete + p.slice(template.length) : props.bind(p))}
          />
          {widget.kind === "list"
            ? (
              <button
                type="button"
                aria-label={`Remove item ${key}`}
                disabled={mixed}
                title={mixed ? "The selected Entities' lists differ" : undefined}
                onClick={() => {
                  if (!mixed) commitEach(props, path, (list) => withoutItem(list, Number(key)));
                }}
              >
                ×
              </button>
            )
            : null}
        </div>
      ))}
      {widget.kind === "list" && itemDef !== null
        ? (
          <button
            type="button"
            aria-label={`Add item to ${props.label}`}
            onClick={() => commitEach(props, path, (list) => withItem(list, defaultOf(itemDef)))}
          >
            +
          </button>
        )
        : null}
    </fieldset>
  );
}
