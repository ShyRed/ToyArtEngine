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
import { setFieldCommand } from "../commands/field_commands.ts";
import { fieldAtPath, parseFieldPath } from "../commands/field_path.ts";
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
  readonly uid: string;
  readonly component: RegisteredComponent;
  readonly data: Readonly<Record<string, unknown>>;
  readonly context: EditorContext;
}

/** Writes `value` at `path` after validation; returns the first problem message, or null. */
export function commit(props: FieldProps, path: string, value: unknown): string | null {
  const problems = validateFieldInput(props.component, props.data, path, value);
  if (problems.length > 0) return problems[0].message;
  props.context.session.commands.run(setFieldCommand(props.uid, props.component.name, path, value));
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
  },
): VNode {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const gesture = useRef<{ end(): void } | null>(null);
  return (
    <input
      type="text"
      value={draft ?? props.text}
      aria-label={props.ariaLabel}
      aria-invalid={error === null ? undefined : "true"}
      title={error ?? undefined}
      onFocus={() => {
        gesture.current = props.context.session.commands.beginGesture(
          `Edit ${props.component.name}.${props.path}`,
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
        setError(commit(props, props.path, parsed.value));
      }}
      onBlur={() => {
        gesture.current?.end();
        gesture.current = null;
        if (error === null) setDraft(null);
      }}
    />
  );
}
