/** @jsxImportSource preact */
/**
 * The Prefab actions the editor's UI calls (EDT-08, M08 §11): create from the selection, edit in
 * isolation with its "Editing prefab.<name>" bar (Save, Close), and create a variant.
 *
 * @module
 */

import type { VNode } from "preact";
import { contentStateOf } from "../save/content_state.ts";
import { contentTools } from "../save/content_tools.ts";
import type { ContentContext } from "../save/seams.ts";
import { createPrefabFromSelection } from "./create_prefab.ts";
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
  });
  if (isolation === null) return state.save.toast(`TAE9603 ${prefabId} is not a Project document.`);
  state.isolation.value = isolation;
}

/** Closes isolation: the Level's Edit State comes back exactly. */
export function closeIsolation(context: ContentContext): void {
  const state = contentStateOf(context);
  const isolation = state.isolation.value;
  if (isolation === null) return;
  closePrefabIsolation(isolation, context.host.world);
  state.isolation.value = null;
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
  const save = async () => {
    if (state.documents === null) return;
    const result = await savePrefabIsolation(
      isolation,
      context.host.world,
      contentTools(),
      state.documents,
    );
    state.save.toast(
      result.ok
        ? `Saved ${isolation.prefabId}`
        : `TAE9602 ${isolation.prefabId} changed on the server.`,
    );
  };
  return (
    <div class="toyart-editor-isolation-bar" role="status">
      <span>Editing {isolation.prefabId}</span>
      <button type="button" data-editor-action="editor.savePrefab" onClick={() => void save()}>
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
