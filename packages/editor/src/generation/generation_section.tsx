/** @jsxImportSource preact */
/**
 * The Generation section of the Level settings panel (EDT-11, M12 §14): the Level Recipe (a select
 * of the step Recipes plus None), the world seed with a reroll button and the override rows per
 * step (cosmetic from the Generator registry, critical from the server's catalog). Every change is
 * one `setLevelSettingsCommand`; a slider drag is one gesture, so one undo step. Changes of the
 * Recipe, the seed or a critical override also reach the live preview ({@link previewFollowerOf}).
 *
 * @module
 */

import { commandLabels } from "../commands/command_labels.ts";
import type { VNode } from "preact";
import { useRef } from "preact/hooks";
import type { GeneratorRegistry } from "@toyart/procgen";
import type { LevelSettings } from "@toyart/world";
import { recipeLibraryOf } from "../recipes/recipe_list.tsx";
import { contentTools } from "../save/content_tools.ts";
import type { ContentContext } from "../save/seams.ts";
import { criticalCatalogOf, type CriticalCatalogState } from "./critical_catalog.ts";
import { previewFollowerOf } from "./critical_preview_wiring.ts";
import type { CriticalPreviewStatus } from "./critical_preview.ts";
import {
  generationCommand,
  rowNumber,
  selectRecipe,
  withRerolledSeed,
  withSeed,
} from "./generation_edits.ts";
import {
  type GenerationGroup,
  generationGroups,
  type GenerationRow,
  stepRecipeNames,
} from "./generation_rows.ts";
import {
  type LevelRecipeOverrideValue,
  type LevelRecipeSetting,
  recipeSettingOf,
  withOverride,
} from "./level_recipe_setting.ts";

/** Hosts whose TAE9612 was already logged (once per session). */
const loggedUnavailable = new WeakSet<object>();

/** Writes `setting` as one command (inside a running gesture it merges into that gesture). */
type Apply = (setting: LevelRecipeSetting | null) => void;

/** The input of one override row. */
function RowInput(props: {
  readonly row: GenerationRow;
  readonly context: ContentContext;
  readonly write: (value: LevelRecipeOverrideValue) => void;
}): VNode {
  const { row, context, write } = props;
  const gesture = useRef<{ end(): void } | null>(null);
  const begin = () => {
    gesture.current ??= context.session.commands.beginGesture(
      commandLabels.levelRecipeOverride(row.key),
    );
  };
  const end = () => {
    gesture.current?.end();
    gesture.current = null;
  };
  const label = `Override ${row.key}`;
  const disabled = row.readOnly;
  switch (row.control) {
    case "checkbox":
      return (
        <input
          type="checkbox"
          aria-label={label}
          disabled={disabled}
          checked={row.value === true}
          onChange={(event) => write(event.currentTarget.checked)}
        />
      );
    case "select":
      return (
        <select
          aria-label={label}
          disabled={disabled}
          value={String(row.value)}
          onChange={(event) => write(event.currentTarget.value)}
        >
          {(row.values ?? []).map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      );
    case "text":
      return (
        <input
          type="text"
          aria-label={label}
          disabled={disabled}
          value={String(row.value ?? "")}
          onChange={(event) => write(event.currentTarget.value)}
        />
      );
  }
  const number = (text: string) => {
    const value = rowNumber(row, text);
    if (value !== null) write(value);
  };
  const slider = row.control === "slider" && row.min !== undefined && row.max !== undefined;
  return (
    <span class="tae-vector">
      {slider
        ? (
          <input
            type="range"
            aria-label={`${label} slider`}
            disabled={disabled}
            min={row.min}
            max={row.max}
            step={row.integer === true ? 1 : (row.max! - row.min!) / 100}
            value={Number(row.value)}
            onPointerDown={begin}
            onPointerUp={end}
            onInput={(event) => number(event.currentTarget.value)}
          />
        )
        : null}
      <input
        type="number"
        aria-label={label}
        disabled={disabled}
        step={row.integer === true ? 1 : "any"}
        value={Number(row.value)}
        onChange={(event) => number(event.currentTarget.value)}
      />
      {row.unit === undefined ? null : <span>{row.unit}</span>}
    </span>
  );
}

/** One step's rows. */
function StepGroup(props: {
  readonly group: GenerationGroup;
  readonly setting: LevelRecipeSetting;
  readonly context: ContentContext;
  readonly apply: Apply;
}): VNode {
  const { group, setting, context, apply } = props;
  const write = (key: string, value: LevelRecipeOverrideValue | undefined) =>
    apply(withOverride(setting, key, value));
  return (
    <fieldset class="tae-nested" data-editor-generation-step={group.stepId}>
      <legend>{`Step ${group.stepId} (${group.side}, ${group.generator})`}</legend>
      {group.note === undefined ? null : <p>{group.note}</p>}
      {group.rows.map((row) => (
        <div key={row.key} class="tae-field" data-editor-override={row.key}>
          <label title={row.doc}>{row.overridden ? <strong>{row.param}</strong> : row.param}</label>
          <span class="tae-vector">
            <RowInput row={row} context={context} write={(value) => write(row.key, value)} />
            {row.overridden && !row.readOnly
              ? (
                <button
                  type="button"
                  aria-label={`Reset ${row.key}`}
                  onClick={() => write(row.key, undefined)}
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

/** The preview line under the rows. */
function previewText(status: CriticalPreviewStatus): string | null {
  switch (status.state) {
    case "idle":
      return null;
    case "pending":
      return "Previewing...";
    case "ok":
      return `Preview: Critical Data revision ${status.revision}.`;
    case "failed":
      return `Preview failed${status.code === "" ? "" : ` (${status.code})`}: ${status.message}`;
  }
}

/** The catalog notice (TAE9612), logged once per host. */
function catalogNotice(context: ContentContext, state: CriticalCatalogState): VNode | null {
  if (state.status !== "unavailable") return null;
  if (!loggedUnavailable.has(context.host)) {
    loggedUnavailable.add(context.host);
    context.host.log.warn(state.error);
  }
  return <p role="status" data-editor-code="TAE9612">{state.error.message}</p>;
}

/** The Generation section; `settings` are the working Level settings. */
export function GenerationSection(
  props: { readonly context: ContentContext; readonly settings: LevelSettings },
): VNode | null {
  const { context } = props;
  const world = context.host.world;
  const library = recipeLibraryOf(world);
  if (library === null) return null; // a Game without procgen has no Level Recipes
  const follower = previewFollowerOf(context);
  const catalogState = criticalCatalogOf(context.host).value;
  const setting = recipeSettingOf(props.settings);
  const apply: Apply = (next) =>
    context.session.commands.run(generationCommand(contentTools(), next));
  const hasGenerators = world.registry.resources().some((r) => r.name === "generators");
  const generators = hasGenerators ? world.resource("generators") as GeneratorRegistry : null;
  const names = stepRecipeNames(library);
  const groups = setting === null ? [] : generationGroups({
    library,
    generators,
    catalog: catalogState.status === "ready" ? catalogState.catalog : null,
    setting,
  });
  const preview = previewText(follower.status.value);
  return (
    <fieldset aria-label="Generation" data-editor-generation>
      <legend>Generation</legend>
      <label>
        Level Recipe
        <select
          value={setting?.name ?? ""}
          onChange={(event) => apply(selectRecipe(setting, event.currentTarget.value))}
        >
          <option value="">None</option>
          {setting !== null && !names.includes(setting.name)
            ? <option value={setting.name}>{`${setting.name} (unknown)`}</option>
            : null}
          {names.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      {setting === null ? null : (
        <label>
          Seed
          <input
            type="number"
            min={0}
            step={1}
            value={setting.seed}
            onChange={(event) => {
              const next = withSeed(setting, Number(event.currentTarget.value));
              if (next !== null) apply(next);
            }}
          />
          <button type="button" onClick={() => apply(withRerolledSeed(setting))}>Reroll</button>
        </label>
      )}
      {setting === null ? null : catalogNotice(context, catalogState)}
      {setting === null ? null : groups.map((group) => (
        <StepGroup
          key={group.stepId}
          group={group}
          setting={setting}
          context={context}
          apply={apply}
        />
      ))}
      {preview === null ? null : <p role="status" data-editor-critical-preview>{preview}</p>}
    </fieldset>
  );
}
