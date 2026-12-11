/** @jsxImportSource preact */
/**
 * The `recipe.overrides` field editor (EDT-09, M11 contract §13.3): lists the Recipe's tunable
 * params ({@link overrideGroups}) with their resolved values; a change writes the override key as a
 * typed `{ kind, value }` through a mergeable `setFieldCommand` (a slider drag or a focused field is
 * one gesture, so one undo step); "Reset" removes the key. Render regenerates after its debounce.
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import type { VNode } from "preact";
import { useRef } from "preact/hooks";
import type { FieldDef } from "@toyart/core";
import { setFieldCommand } from "../commands/field_commands.ts";
import { joinFieldPath } from "../commands/field_path.ts";
import type { EditorContext, FieldEditor } from "../extensions/define_extension.ts";
import { sessionInternals } from "../session/editor_state.ts";
import {
  type OverrideGroup,
  overrideGroups,
  type OverrideRow,
  type TypedOverride,
} from "./override_rows.ts";
import { recipeLibraryOf } from "./recipe_list.tsx";

/** What one row needs to write. */
interface RowProps {
  readonly row: OverrideRow;
  readonly uid: string;
  readonly context: EditorContext;
}

/** Writes (or with `undefined` removes) the override `key` of `uid`'s `recipe` Component. */
function writeOverride(
  context: EditorContext,
  uid: string,
  key: string,
  value: TypedOverride | undefined,
): void {
  const path = joinFieldPath("overrides", key);
  context.session.commands.run(setFieldCommand(uid, "recipe", path, value));
}

/** Bounds of a number field, when it has both. */
function boundsOf(def: FieldDef): { min: number; max: number } | null {
  if (def.kind !== "number" && def.kind !== "integer") return null;
  return def.min === undefined || def.max === undefined ? null : { min: def.min, max: def.max };
}

/**
 * `value` clamped to the field's `min` / `max`: a typed number outside the param's range would make
 * the Recipe fail to resolve (TAE7904) and the run keep its old content.
 */
export function clampToField(def: FieldDef, value: number): number {
  if (def.kind !== "number" && def.kind !== "integer") return value;
  let clamped = value;
  if (def.min !== undefined && clamped < def.min) clamped = def.min;
  if (def.max !== undefined && clamped > def.max) clamped = def.max;
  return clamped;
}

/** The input of one row: slider and number, checkbox, select or text. */
function RowInput({ row, uid, context }: RowProps): VNode {
  const gesture = useRef<{ end(): void } | null>(null);
  const begin = () => {
    gesture.current ??= context.session.commands.beginGesture(
      commandLabels.recipeOverride(row.key),
    );
  };
  const end = () => {
    gesture.current?.end();
    gesture.current = null;
  };
  const write = (value: number | string | boolean) =>
    writeOverride(context, uid, row.key, { kind: row.kind, value });
  const label = `Override ${row.key}`;
  if (row.kind === "boolean") {
    return (
      <input
        type="checkbox"
        aria-label={label}
        checked={row.value === true}
        onChange={(event) => write(event.currentTarget.checked)}
      />
    );
  }
  if (row.def.kind === "enum") {
    return (
      <select
        aria-label={label}
        value={String(row.value)}
        onChange={(event) => write(event.currentTarget.value)}
      >
        {row.def.values.map((value) => <option key={value} value={value}>{value}</option>)}
      </select>
    );
  }
  if (row.kind === "string") {
    return (
      <input
        type="text"
        aria-label={label}
        value={String(row.value ?? "")}
        onFocus={begin}
        onBlur={end}
        onInput={(event) => write(event.currentTarget.value)}
      />
    );
  }
  const bounds = boundsOf(row.def);
  const step = row.def.kind === "integer" ? 1 : "any";
  const number = (text: string) => {
    const value = Number(text);
    if (text.trim() === "" || !Number.isFinite(value)) return;
    write(clampToField(row.def, row.def.kind === "integer" ? Math.round(value) : value));
  };
  return (
    <span class="tae-vector">
      {bounds === null ? null : (
        <input
          type="range"
          aria-label={`${label} slider`}
          min={bounds.min}
          max={bounds.max}
          step={row.def.kind === "integer" ? 1 : (bounds.max - bounds.min) / 100}
          value={Number(row.value)}
          onPointerDown={begin}
          onPointerUp={end}
          onInput={(event) => number(event.currentTarget.value)}
        />
      )}
      <input
        type="number"
        aria-label={label}
        step={step}
        value={Number(row.value)}
        onFocus={begin}
        onBlur={end}
        onInput={(event) => number(event.currentTarget.value)}
      />
    </span>
  );
}

/** One group of rows. */
function Group(
  { group, uid, context }: {
    readonly group: OverrideGroup;
    readonly uid: string;
    readonly context: EditorContext;
  },
): VNode {
  return (
    <fieldset class="tae-nested" data-editor-override-group={group.title}>
      <legend>{group.title}</legend>
      {group.rows.map((row) => (
        <div key={row.key} class="tae-field" data-editor-override={row.key}>
          <label title={row.def.doc}>
            {row.overridden ? <strong>{row.param}</strong> : row.param}
          </label>
          <span class="tae-vector">
            <RowInput row={row} uid={uid} context={context} />
            {row.overridden
              ? (
                <button
                  type="button"
                  aria-label={`Reset ${row.key}`}
                  onClick={() => writeOverride(context, uid, row.key, undefined)}
                >
                  Reset
                </button>
              )
              : null}
          </span>
        </div>
      ))}
    </fieldset>
  );
}

/** The editor body for one `recipe` Component. */
function OverridesView(props: {
  readonly value: unknown;
  readonly context: EditorContext;
  readonly uid: string | undefined;
  readonly data: Readonly<Record<string, unknown>> | undefined;
}): VNode {
  const { context, uid, data } = props;
  void sessionInternals(context.session).changes.value; // re-resolve after every command
  const world = context.host.world;
  const library = recipeLibraryOf(world);
  const name = typeof data?.recipe === "string" ? data.recipe : "";
  if (uid === undefined || library === null || name === "" || !library.has(name)) {
    return <p data-editor-field="overrides">No Recipe to tune.</p>;
  }
  const overrides = (props.value ?? {}) as Readonly<Record<string, TypedOverride>>;
  const seed = typeof data?.seed === "number" ? data.seed : 0;
  let groups: OverrideGroup[];
  try {
    groups = overrideGroups(library, world.resource("generators"), name, seed, overrides);
  } catch (error) {
    return <p role="alert">{error instanceof Error ? error.message : String(error)}</p>;
  }
  return (
    <div data-editor-field="overrides">
      {groups.map((group) => <Group key={group.title} group={group} uid={uid} context={context} />)}
    </div>
  );
}

/** The `recipe.overrides` field editor. */
export const RECIPE_OVERRIDES_EDITOR: FieldEditor = {
  name: "recipeOverrides",
  appliesTo: "recipe.overrides",
  render: ({ value, context, uid, data }) => (
    <OverridesView value={value} context={context} uid={uid} data={data} />
  ),
};
