/** @jsxImportSource preact */
/**
 * The Prefab actions the editor's UI calls (EDT-08, M08 §11): create from the selection, edit in
 * isolation with its "Editing prefab.<name>" bar (Save, Close), create a variant, and apply or
 * revert the overrides of the selected instance (palette commands, Apply after a confirmation).
 *
 * @module
 */

import type { VNode } from "preact";
import { contentStateOf } from "../save/content_state.ts";
import { contentTools } from "../save/content_tools.ts";
import type { ContentContext } from "../save/seams.ts";
import { createPrefabFromSelection } from "./create_prefab.ts";
import {
  APPLY_IS_NOT_UNDOABLE,
  applyOverrides,
  prefabOfInstance,
  revertInstanceCommand,
} from "./prefab_overrides_flow.ts";
import {
  closePrefabIsolation,
  createVariant,
  openPrefabIsolation,
  savePrefabIsolation,
} from "./prefab_isolation.ts";

/** NO_SERVER message for Prefab writes. */
const NO_SERVER = "TAE9606 Prefab editing needs a Game server.";

/** The ids the working document reserves: its entry ids and retiredIds. */
export function reservedIds(context: ContentContext): ReadonlySet<string> {
  const base = contentStateOf(context).save.base();
  return new Set([
    ...(base?.entities.map((entry) => entry.id) ?? []),
    ...(base?.retiredIds ?? []),
  ]);
}

/** "Create Prefab from selection": writes the Prefab and replaces the selection by an instance. */
export async function createPrefabFromCurrentSelection(
  context: ContentContext,
  name: string,
): Promise<void> {
  const state = contentStateOf(context);
  if (state.documents === null) return state.save.toast(NO_SERVER);
  const outcome = await createPrefabFromSelection({
    world: context.host.world,
    selection: context.session.selection.uids.value,
    name,
    tools: contentTools(),
    documents: state.documents,
    reserved: reservedIds(context),
  });
  if (!outcome.ok) return state.save.toast(outcome.message);
  context.session.commands.run(outcome.command);
  context.session.selection.set([outcome.instanceUid]);
  state.save.toast(`Created ${outcome.prefabId}`);
}

/** Opens a Prefab in isolation (the Level's Edit State is kept as a dump). */
export async function editPrefab(context: ContentContext, prefabId: string): Promise<void> {
  const state = contentStateOf(context);
  if (state.documents === null) return state.save.toast(NO_SERVER);
  if (state.isolation.value !== null) closeIsolation(context);
  const isolation = await openPrefabIsolation({
    host: context.host,
    documents: state.documents,
    prefabId,
    level: state.save.base(),
    commands: context.session.commands,
  });
  if (isolation === null) return state.save.toast(`TAE9603 ${prefabId} is not a Project document.`);
  state.isolation.value = isolation;
}

/** Closes isolation: the Level's Edit State and its undo history come back exactly. */
export function closeIsolation(context: ContentContext): void {
  const state = contentStateOf(context);
  const isolation = state.isolation.value;
  if (isolation === null) return;
  closePrefabIsolation(isolation, context.host);
  state.isolation.value = null;
}

/**
 * Saves the Prefab edited in isolation (the bar's Save, and Ctrl+S while a Prefab is isolated):
 * a revision-checked write of the Prefab document, never of the Level. Marks the isolation's
 * undo history saved on success.
 */
export async function saveIsolatedPrefab(context: ContentContext): Promise<void> {
  const state = contentStateOf(context);
  const isolation = state.isolation.value;
  if (isolation === null) return;
  if (state.documents === null) return state.save.toast(NO_SERVER);
  try {
    const result = await savePrefabIsolation(
      isolation,
      context.host.world,
      contentTools(),
      state.documents,
    );
    if (result.ok) context.session.commands.markSaved();
    state.save.toast(
      result.ok
        ? `Saved ${isolation.prefabId}`
        : `TAE9602 ${isolation.prefabId} changed on the server.`,
    );
  } catch (error) {
    state.save.toast(`TAE9603 ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * The Level-level Prefab instance the primary selection belongs to (the selected instance root,
 * or the root of the instance a selected child belongs to), or null.
 */
export function selectedInstance(context: ContentContext): string | null {
  const uid = context.session.selection.primary.value ?? context.session.selection.uids.value[0];
  if (uid === undefined || uid === null) return null;
  const root = uid.split("/")[0];
  return prefabOfInstance(context.host.world, root) === undefined ? null : root;
}

/** "Revert overrides": respawns the selected instance from its Prefab (one undoable command). */
export function revertSelectedOverrides(context: ContentContext): void {
  const state = contentStateOf(context);
  const uid = selectedInstance(context);
  if (uid === null) return state.save.toast("Select a Prefab instance to revert its overrides.");
  const command = revertInstanceCommand(context.host.world, uid, contentTools());
  if (command === null) return state.save.toast(`${uid} is not a Prefab instance.`);
  context.session.commands.run(command);
  context.session.selection.set([uid]);
}

/**
 * "Apply overrides" after its confirmation: writes the selected instance's overrides (placement
 * excluded) into its Prefab document. Not undoable (the confirmation says so).
 */
export async function applySelectedOverrides(context: ContentContext): Promise<void> {
  const state = contentStateOf(context);
  if (state.documents === null) return state.save.toast(NO_SERVER);
  const uid = selectedInstance(context);
  if (uid === null) return state.save.toast("Select a Prefab instance to apply its overrides.");
  const outcome = await applyOverrides({
    world: context.host.world,
    instanceUid: uid,
    tools: contentTools(),
    documents: state.documents,
  });
  state.save.toast(
    outcome.ok ? `Applied ${uid}'s overrides to ${outcome.prefabId}` : outcome.message,
  );
}

/** The "Apply overrides" confirmation (the Prefab save is not undoable, §11). */
export function ApplyOverridesDialog(
  props: { readonly context: ContentContext; readonly onDone: () => void },
): VNode {
  const uid = selectedInstance(props.context);
  return (
    <div class="toyart-editor-dialog" role="dialog" aria-modal="true" data-editor-dialog="confirm">
      <p>Apply the overrides of {uid ?? "the selection"} to its Prefab?</p>
      <p role="note">{APPLY_IS_NOT_UNDOABLE}</p>
      <div class="toyart-editor-dialog-actions">
        <button
          type="button"
          data-editor-action="editor.applyOverridesConfirm"
          onClick={async () => {
            props.onDone();
            await applySelectedOverrides(props.context);
          }}
        >
          Apply
        </button>
        <button type="button" onClick={props.onDone}>Cancel</button>
      </div>
    </div>
  );
}

/** "Create variant" of a Prefab. */
export async function createPrefabVariant(
  context: ContentContext,
  baseId: string,
  name: string,
): Promise<void> {
  const state = contentStateOf(context);
  if (state.documents === null) return state.save.toast(NO_SERVER);
  try {
    const result = await createVariant(state.documents, baseId, name);
    state.save.toast(
      result.ok ? `Created prefab.${name}` : `TAE9603 prefab.${name} already exists.`,
    );
  } catch (error) {
    state.save.toast(`TAE9603 ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** The "Editing prefab.<name>" bar with Save and Close; nothing when no Prefab is isolated. */
export function PrefabIsolationBar(props: { readonly context: ContentContext }): VNode | null {
  const { context } = props;
  const state = contentStateOf(context);
  const isolation = state.isolation.value;
  if (isolation === null) return null;
  return (
    <div class="toyart-editor-isolation-bar" role="status">
      <span>Editing {isolation.prefabId}</span>
      <button
        type="button"
        data-editor-action="editor.savePrefab"
        onClick={() => void saveIsolatedPrefab(context)}
      >
        Save
      </button>
      <button
        type="button"
        data-editor-action="editor.closePrefab"
        onClick={() => closeIsolation(context)}
      >
        Close
      </button>
    </div>
  );
}
