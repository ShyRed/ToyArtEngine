/** @jsxImportSource preact */
/**
 * Inspector field widgets (M08 §10.1): one Preact view per {@link FieldWidget} kind, built on the
 * shared edit helpers of `field_edit.tsx`. Fields carry `data-editor-field="<path>"`.
 *
 * @module
 */

import { createData } from "@toyart/core";
import type { VNode } from "preact";
import { joinFieldPath, parseFieldPath, valueAtPath } from "../commands/field_path.ts";
import { sessionInternals } from "../session/editor_state.ts";
import {
  commit,
  defAt,
  defaultOf,
  type FieldProps,
  numberParse,
  TextInput,
} from "./field_edit.tsx";
import { eulerDegToQuat, parseNumberInput, quatToEulerDeg } from "./field_input.ts";
import { ITEM_PATH, type NamedWidget } from "./inspector_model.ts";

export type { FieldProps } from "./field_edit.tsx";

/** One field row (label + editor). */
export function FieldView(props: FieldProps): VNode {
  const { widget } = props;
  const path = props.bind(widget.path);
  const steps = parseFieldPath(path) ?? [];
  const value = valueAtPath(props.data, steps);
  const row = (body: VNode | VNode[]) => (
    <div class="tae-field" data-editor-field={path}>
      <label title={props.doc}>{props.label}</label>
      <div>{body}</div>
    </div>
  );
  const text = (
    sub: string,
    ariaLabel: string,
    integer = false,
    current = valueAtPath(props.data, parseFieldPath(sub) ?? []),
  ) => (
    <TextInput
      {...props}
      path={sub}
      text={current === undefined ? "" : String(current)}
      parse={numberParse(integer)}
      ariaLabel={ariaLabel}
    />
  );
  switch (widget.kind) {
    case "number":
    case "integer":
      return row(text(path, props.label, widget.kind === "integer"));
    case "range":
      return row(
        <div class="tae-vector">
          {text(`${path}[0]`, `${props.label} min`)}
          {text(`${path}[1]`, `${props.label} max`)}
        </div>,
      );
    case "vec2":
    case "vec3":
      return row(
        <div class="tae-vector">
          {(widget.kind === "vec2" ? ["x", "y"] : ["x", "y", "z"]).map((axis) =>
            text(joinFieldPath(path, axis), `${props.label} ${axis}`)
          )}
        </div>,
      );
    case "quat": {
      const euler = quatToEulerDeg(value as { x: number; y: number; z: number; w: number });
      return row(
        <div class="tae-vector">
          {(["x", "y", "z"] as const).map((axis) => (
            <TextInput
              {...props}
              key={axis}
              path={path}
              text={String(euler[axis])}
              ariaLabel={`${props.label} ${axis} (degrees)`}
              parse={(input) => {
                const degrees = parseNumberInput(input);
                return degrees === null
                  ? null
                  : { value: eulerDegToQuat({ ...euler, [axis]: degrees }) };
              }}
            />
          ))}
        </div>,
      );
    }
    case "boolean":
      return row(
        <input
          type="checkbox"
          aria-label={props.label}
          checked={value === true}
          onChange={(event) =>
            commit(props, path, (event.currentTarget as HTMLInputElement).checked)}
        />,
      );
    case "enum":
      return row(
        <select
          aria-label={props.label}
          value={String(value)}
          onChange={(event) =>
            commit(props, path, (event.currentTarget as HTMLSelectElement).value)}
        >
          {widget.values.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>,
      );
    case "literal":
      return row(<output aria-label={props.label}>{String(widget.value)}</output>);
    case "text":
    case "assetId":
    case "stableId":
    case "color":
      return row(
        <TextInput
          {...props}
          path={path}
          text={typeof value === "string" ? value : ""}
          ariaLabel={props.label}
          parse={(input) => ({ value: input })}
        />,
      );
    case "entity": {
      const target = typeof value === "number"
        ? props.context.host.world.get(value as never)
        : undefined;
      const shown = target?.uid?.value ?? (value === null ? "" : `~${String(value)}`);
      return row(
        <div class="tae-vector">
          <TextInput
            {...props}
            path={path}
            text={shown}
            ariaLabel={props.label}
            parse={(input) => ({ value: input === "" ? null : input })}
          />
          <button
            type="button"
            aria-label={`${props.label}: use the selected Entity`}
            onClick={() => {
              const primary = props.context.session.selection.primary.value;
              if (primary !== null && primary !== props.uid) commit(props, path, primary);
            }}
          >
            ◎
          </button>
        </div>,
      );
    }
    case "custom":
      return row(<CustomField {...props} path={path} value={value} name={widget.editor} />);
    case "object":
      return (
        <fieldset class="tae-nested" data-editor-field={path}>
          <legend>{props.label}</legend>
          {widget.fields.map((named) => (
            <NamedFieldView
              key={named.name}
              {...props}
              named={named}
            />
          ))}
        </fieldset>
      );
    case "optional": {
      const present = value !== undefined;
      const def = defAt(props, path);
      return (
        <div data-editor-field={path}>
          <label>
            <input
              type="checkbox"
              checked={present}
              onChange={() => {
                const inner = def?.kind === "optional" ? def.field : def;
                commit(props, path, present || inner === null ? undefined : defaultOf(inner));
              }}
            />
            {props.label}
          </label>
          {present ? <FieldView {...props} widget={widget.field} /> : null}
        </div>
      );
    }
    case "list":
    case "record":
    case "variant":
      return <CollectionField {...props} path={path} value={value} />;
  }
}

/** A named field inside an object or a Component. */
export function NamedFieldView(
  props: Omit<FieldProps, "widget" | "label" | "doc"> & { readonly named: NamedWidget },
): VNode {
  const { named, ...rest } = props;
  return <FieldView {...rest} widget={named.widget} label={named.name} doc={named.doc} />;
}

/** A registered field editor. */
function CustomField(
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
function CollectionField(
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
  return (
    <fieldset class="tae-nested" data-editor-field={path}>
      <legend>{props.label}</legend>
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
                onClick={() =>
                  commit(props, path, (value as unknown[]).filter((_, i) => String(i) !== key))}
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
            onClick={() =>
              commit(props, path, [...((value as unknown[]) ?? []), defaultOf(itemDef)])}
          >
            +
          </button>
        )
        : null}
    </fieldset>
  );
}
