/** @jsxImportSource preact */
/**
 * What inspector widgets share (M08 §10.1): the props every field view receives, validated
 * writes through `setFieldCommand`, and the text input that is one gesture while focused (typing
 * merges into one undo step; invalid input stays, marked, with the TAE code as its tooltip).
 *
 * @module
 */

import { createData, type FieldDef, type RegisteredComponent } from "@toyart/core";
import type { VNode } from "preact";
import { useRef, useState } from "preact/hooks";
import { commandLabels } from "../commands/command_labels.ts";
import { writeEachFieldCommand, writeFieldCommand } from "./mixed_values.ts";
import { fieldAtPath, parseFieldPath, valueAtPath } from "../commands/field_path.ts";
import type { EditorContext } from "../extensions/define_extension.ts";
import { parseNumberInput, validateFieldInput } from "./field_input.ts";
import type { FieldWidget } from "./inspector_model.ts";

/** What every widget view receives. */
export interface FieldProps {
  readonly widget: FieldWidget;
  readonly label: string;
  readonly doc?: string;
  /** Maps a template path (with `[]`) to the concrete one. */
  readonly bind: (path: string) => string;
  /** The primary inspected Entity. */
  readonly uid: string;
  readonly component: RegisteredComponent;
  /** The primary Entity's Component data. */
  readonly data: Readonly<Record<string, unknown>>;
  readonly context: EditorContext;
  /** Since M22 (§9): every inspected Entity (default: `uid` alone); writes go to all of them. */
  readonly uids?: readonly string[];
  /** Since M22: their Component data, parallel to `uids` (default: `data` alone). */
  readonly datas?: readonly Readonly<Record<string, unknown>>[];
}

/** Every Entity a field edit writes to. */
export function targetUids(props: FieldProps): readonly string[] {
  return props.uids ?? [props.uid];
}

/** The Component data of every inspected Entity. */
export function targetDatas(props: FieldProps): readonly Readonly<Record<string, unknown>>[] {
  return props.datas ?? [props.data];
}

/**
 * Writes `value` at `path` on every inspected Entity after validation (one undo step); returns
 * the first problem message, or null.
 */
export function commit(props: FieldProps, path: string, value: unknown): string | null {
  for (const data of targetDatas(props)) {
    const problems = validateFieldInput(props.component, data, path, value);
    if (problems.length > 0) return problems[0].message;
  }
  props.context.session.commands.run(
    writeFieldCommand(targetUids(props), props.component.name, path, value),
  );
  return null;
}

/**
 * Like {@link commit}, but each inspected Entity gets a value computed from its own value at
 * `path` (`valueFor`), so a partial edit keeps the rest of each Entity's value (M22 §9).
 */
export function commitEach(
  props: FieldProps,
  path: string,
  valueFor: (current: unknown) => unknown,
): string | null {
  const datas = targetDatas(props);
  const steps = parseFieldPath(path) ?? [];
  for (const data of datas) {
    const value = valueFor(valueAtPath(data, steps));
    const problems = validateFieldInput(props.component, data, path, value);
    if (problems.length > 0) return problems[0].message;
  }
  props.context.session.commands.run(
    writeEachFieldCommand(targetUids(props), datas, props.component.name, path, valueFor),
  );
  return null;
}

/** The field definition at a concrete path. */
export function defAt(props: FieldProps, path: string): FieldDef | null {
  const steps = parseFieldPath(path);
  return steps === null ? null : fieldAtPath(props.component.fields, steps, props.data);
}

/** A default value of a field definition. */
export function defaultOf(def: FieldDef): unknown {
  return (createData({ value: def }, {}) as { value: unknown }).value;
}

/** Parses typed numbers (integers only when `integer`). */
export const numberParse = (integer: boolean) => (text: string) => {
  const value = parseNumberInput(text);
  if (value === null || (integer && !Number.isInteger(value))) return null;
  return { value };
};

/** A text-like input that is one gesture while focused. */
export function TextInput(
  props: FieldProps & {
    readonly path: string;
    readonly text: string;
    readonly parse: (text: string) => { value: unknown } | null;
    readonly ariaLabel: string;
    /** Since M22 (§9): the Entities' values differ (shown empty with an em dash placeholder). */
    readonly mixed?: boolean;
    /**
     * Each Entity's new value from the parsed one and its own current value (default: the parsed
     * value for every Entity); used by edits of part of a value, such as one rotation axis.
     */
    readonly eachValue?: (parsed: unknown, current: unknown) => unknown;
  },
): VNode {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gesture = useRef<{ end(): void } | null>(null);
  return (
    <input
      type="text"
      value={draft ?? (props.mixed === true ? "" : props.text)}
      placeholder={props.mixed === true ? "\u2014" : undefined}
      data-mixed={props.mixed === true ? "true" : undefined}
      aria-label={props.mixed === true ? `${props.ariaLabel}: mixed` : props.ariaLabel}
      aria-invalid={error === null ? undefined : "true"}
      title={error ?? undefined}
      onFocus={() => {
        gesture.current = props.context.session.commands.beginGesture(
          commandLabels.setField(props.component.name, props.path, targetUids(props).length),
        );
      }}
      onInput={(event) => {
        const text = (event.currentTarget as HTMLInputElement).value;
        setDraft(text);
        const parsed = props.parse(text);
        if (parsed === null) {
          setError("TAE1003: not a valid value");
          return;
        }
        const each = props.eachValue;
        setError(
          each === undefined
            ? commit(props, props.path, parsed.value)
            : commitEach(props, props.path, (current) => each(parsed.value, current)),
        );
      }}
      onBlur={() => {
        gesture.current?.end();
        gesture.current = null;
        if (error === null) setDraft(null);
      }}
    />
  );
}
