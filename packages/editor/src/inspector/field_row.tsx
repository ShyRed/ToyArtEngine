/** @jsxImportSource preact */
/**
 * Parts of an inspector row (EDT-30, M22 §9): the scrub label of number fields and vector axes
 * (one scrub = one undo step), and the reset button of a field whose value differs from its
 * schema default ("Reset <Component>.<path>").
 *
 * @module
 */

import type { ComponentChildren, VNode } from "preact";
import type { EditorCommand } from "../commands/command.ts";
import { commandLabels } from "../commands/command_labels.ts";
import { IconButton } from "../ui/icon_button.tsx";
import { defAt, defaultOf, type FieldProps, targetDatas, targetUids } from "./field_edit.tsx";
import { relabelled, sameValue, valuesAt, writeFieldCommand } from "./mixed_values.ts";
import { beginScrub, type ScrubSpec } from "./scrub.ts";

/** Props of {@link ScrubLabel}. */
export interface ScrubLabelProps {
  readonly field: FieldProps;
  /** The concrete path the scrub writes (the gesture's label names it). */
  readonly path: string;
  readonly spec: ScrubSpec;
  /** The value the scrub starts from. */
  readonly start: number;
  /** The command for a scrubbed value (default: write `path` on every inspected Entity). */
  readonly write?: (value: number) => EditorCommand;
  readonly class?: string;
  readonly title?: string;
  readonly children: ComponentChildren;
}

/** A label that scrubs its number when dragged horizontally. */
export function ScrubLabel(props: ScrubLabelProps): VNode {
  const { field, path } = props;
  const uids = targetUids(field);
  const write = props.write ??
    ((value: number) => writeFieldCommand(uids, field.component.name, path, value));
  return (
    <label
      class={props.class === undefined ? "tae-scrub" : `tae-scrub ${props.class}`}
      title={props.title}
      data-scrub={path}
      onPointerDown={(event) => {
        if (event.button !== 0 || !Number.isFinite(props.start)) return;
        event.preventDefault();
        const target = event.currentTarget as HTMLElement;
        target.setPointerCapture?.(event.pointerId);
        const startX = event.clientX;
        const scrub = beginScrub(
          field.context.session.commands,
          commandLabels.setField(field.component.name, path, uids.length),
          props.start,
          props.spec,
          write,
        );
        const move = (moved: PointerEvent) =>
          scrub.move(moved.clientX - startX, { shift: moved.shiftKey, alt: moved.altKey });
        const up = () => {
          target.removeEventListener("pointermove", move);
          target.removeEventListener("pointerup", up);
          target.removeEventListener("pointercancel", up);
          scrub.end();
        };
        target.addEventListener("pointermove", move);
        target.addEventListener("pointerup", up);
        target.addEventListener("pointercancel", up);
      }}
    >
      {props.children}
    </label>
  );
}

/** True when any inspected Entity's value at `path` differs from the schema default. */
export function differsFromDefault(field: FieldProps, path: string): boolean {
  const def = defAt(field, path);
  if (def === null) return false;
  const fallback = defaultOf(def);
  return valuesAt(targetDatas(field), path).some((value) => !sameValue(value, fallback));
}

/** The reset button of a field (nothing when every value is the default). */
export function ResetButton(
  props: { readonly field: FieldProps; readonly path: string },
): VNode | null {
  const { field, path } = props;
  if (!differsFromDefault(field, path)) return null;
  const def = defAt(field, path);
  if (def === null) return null;
  const name = field.component.name;
  return (
    <IconButton
      icon="rotate-ccw"
      label={`Reset ${field.label}`}
      tooltip={commandLabels.resetField(name, path)}
      class="tae-reset"
      onClick={() =>
        field.context.session.commands.run(
          relabelled(
            writeFieldCommand(targetUids(field), name, path, defaultOf(def)),
            commandLabels.resetField(name, path),
          ),
        )}
    />
  );
}
