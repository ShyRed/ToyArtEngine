/** @jsxImportSource preact */
/**
 * Inspector field widgets (M08 §10.1): one Preact view per {@link FieldWidget} kind, built on the
 * shared edit helpers of `field_edit.tsx`. Fields carry `data-editor-field="<path>"`.
 *
 * @module
 */

import type { VNode } from "preact";
import { joinFieldPath, parseFieldPath, valueAtPath } from "../commands/field_path.ts";
import {
  commit,
  defAt,
  defaultOf,
  type FieldProps,
  numberParse,
  targetDatas,
  targetUids,
  TextInput,
} from "./field_edit.tsx";
import { parseNumberInput, quatToEulerDeg } from "./field_input.ts";
import type { NamedWidget } from "./inspector_model.ts";
import { ColorField } from "./color_field.tsx";
import { CollectionField, CustomField } from "./collection_field.tsx";
import { ResetButton, ScrubLabel } from "./field_row.tsx";
import { isMixed, quatWithAxis, writeQuatAxisCommand } from "./mixed_values.ts";
import type { ScrubSpec } from "./scrub.ts";

export type { FieldProps } from "./field_edit.tsx";

/** One field row (label + editor). */
export function FieldView(props: FieldProps): VNode {
  const { widget } = props;
  const path = props.bind(widget.path);
  const steps = parseFieldPath(path) ?? [];
  const value = valueAtPath(props.data, steps);
  const datas = targetDatas(props);
  const mixedAt = (sub: string) => datas.length > 1 && isMixed(datas, sub);
  const mixed = mixedAt(path);
  const row = (body: VNode | VNode[], scrub?: ScrubSpec) => (
    <div class="tae-field" data-editor-field={path} data-mixed={mixed ? "true" : undefined}>
      {scrub === undefined ? <label title={props.doc}>{props.label}</label> : (
        <ScrubLabel
          field={props}
          path={path}
          spec={scrub}
          start={Number(value)}
          title={props.doc}
        >
          {props.label}
        </ScrubLabel>
      )}
      <div class="tae-field-value">
        {body}
        <ResetButton field={props} path={path} />
      </div>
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
      mixed={mixedAt(sub)}
    />
  );
  /** One vector axis: its colour bar, a scrub label and its input. */
  const axisInput = (axis: "x" | "y" | "z", body: VNode, scrub: VNode) => (
    <span key={axis} class="tae-axis" data-axis={axis}>
      {scrub}
      {body}
    </span>
  );
  switch (widget.kind) {
    case "number":
    case "integer":
      return row(text(path, props.label, widget.kind === "integer"), {
        integer: widget.kind === "integer",
        min: widget.min,
        max: widget.max,
        ...(widget.kind === "number" && widget.step !== undefined ? { step: widget.step } : {}),
      });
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
          {(widget.kind === "vec2" ? ["x", "y"] as const : ["x", "y", "z"] as const).map((axis) => {
            const sub = joinFieldPath(path, axis);
            const current = Number(valueAtPath(props.data, parseFieldPath(sub) ?? []));
            return axisInput(
              axis,
              text(sub, `${props.label} ${axis}`),
              <ScrubLabel field={props} path={sub} spec={{ integer: false }} start={current}>
                {axis.toUpperCase()}
              </ScrubLabel>,
            );
          })}
        </div>,
      );
    case "quat": {
      const euler = quatToEulerDeg(value as { x: number; y: number; z: number; w: number });
      const uids = targetUids(props);
      // Each Entity keeps its own other two axes (M22 §9): an edit of Y never copies X and Z.
      return row(
        <div class="tae-vector">
          {(["x", "y", "z"] as const).map((axis) =>
            axisInput(
              axis,
              <TextInput
                {...props}
                key={axis}
                path={path}
                text={String(euler[axis])}
                ariaLabel={`${props.label} ${axis} (degrees)`}
                mixed={mixed}
                parse={(input) => {
                  const degrees = parseNumberInput(input);
                  return degrees === null ? null : { value: degrees };
                }}
                eachValue={(degrees, current) => quatWithAxis(current, axis, Number(degrees))}
              />,
              <ScrubLabel
                field={props}
                path={path}
                spec={{ integer: false, step: 1 }}
                start={euler[axis]}
                write={(degrees) =>
                  writeQuatAxisCommand(
                    uids,
                    targetDatas(props),
                    props.component.name,
                    path,
                    axis,
                    degrees,
                  )}
              >
                {axis.toUpperCase()}
              </ScrubLabel>,
            )
          )}
        </div>,
      );
    }
    case "boolean":
      return row(
        <input
          type="checkbox"
          aria-label={mixed ? `${props.label}: mixed` : props.label}
          aria-checked={mixed ? "mixed" : undefined}
          data-mixed={mixed ? "true" : undefined}
          checked={!mixed && value === true}
          onChange={(event) =>
            commit(props, path, (event.currentTarget as HTMLInputElement).checked)}
        />,
      );
    case "enum":
      return row(
        <select
          aria-label={mixed ? `${props.label}: mixed` : props.label}
          data-mixed={mixed ? "true" : undefined}
          value={mixed ? "" : String(value)}
          onChange={(event) =>
            commit(props, path, (event.currentTarget as HTMLSelectElement).value)}
        >
          {mixed ? <option value="" disabled>—</option> : null}
          {widget.values.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>,
      );
    case "literal":
      return row(<output aria-label={props.label}>{String(widget.value)}</output>);
    case "color":
      return row(
        <ColorField
          field={props}
          path={path}
          value={value}
          paletteSlots={widget.paletteSlots}
          mixed={mixed}
        />,
      );
    case "text":
    case "assetId":
    case "stableId":
      return row(
        <TextInput
          {...props}
          path={path}
          text={typeof value === "string" ? value : ""}
          ariaLabel={props.label}
          mixed={mixed}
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
