/** @jsxImportSource preact */
/**
 * The asset browser (EDT-07, M08 §14.1): manifest Assets and uploads grouped by type, search and
 * type filter, thumbnails, drag into the viewport, file drops uploaded to the Game server, and
 * "Find usages". Prefab rows open isolation and create variants. Recipes (Project Recipe Assets
 * and the shipped Generator Presets) drag in as `recipe` Entities (M11 §13.2).
 *
 * @module
 */

import { type AssetType } from "@toyart/assets";
import type { VNode } from "preact";
import { useEffect, useState } from "preact/hooks";
import { workingSettings } from "../levels/level_settings_panel.tsx";
import { LAYER_DEPTHS } from "../layers/layer_depths.ts";
import {
  createPrefabVariant,
  editPrefab,
  PrefabIsolationBar,
  reservedIds,
} from "../prefab_editing/prefab_actions.tsx";
import { contentStateOf } from "../save/content_state.ts";
import { contentTools } from "../save/content_tools.ts";
import type { ContentContext, ContentPanel, UploadedAssetInfo } from "../save/seams.ts";
import {
  type AssetUsages,
  dropAssetCommand,
  findAssetUsages,
  uploadFiles,
} from "./asset_actions.ts";
import { ASSET_GROUP_ORDER, assetListItems, filterAssets, groupAssets } from "./asset_list.ts";
import { ASSET_DRAG_TYPE, AssetRow } from "./asset_row.tsx";
import { dropPoint, editingPlane } from "./viewport_drop.ts";
import { dropRecipeCommand } from "../recipes/recipe_drop.ts";
import { droppedRecipeName, RecipeList } from "../recipes/recipe_list.tsx";

/** Uploads one drop's files and reports the result as toasts. */
async function uploadDropped(context: ContentContext, files: FileList | undefined): Promise<void> {
  const state = contentStateOf(context);
  if (files === undefined || files.length === 0) return;
  if (state.uploads === null) return state.save.toast("TAE9606 Uploads need a Game server.");
  const uploads = state.uploads;
  const report = await uploadFiles({
    client: uploads,
    files: [...files].map((file) => ({ blob: file, name: file.name })),
    registry: context.host.assets,
    // Manifest files are blob paths of the Project ("blobs/sha256-<hex>"), fetched with the token.
    source: { description: "uploads", fetch: (file) => uploads.fetchFile(file) },
  });
  for (const error of report.errors) state.save.toast(error);
  for (const uploaded of report.uploaded) state.save.toast(`Uploaded ${uploaded.id}`);
}

/** Handles drops on the viewport: Assets from the browser spawn, desktop files upload. */
function useViewportDrop(context: ContentContext): void {
  useEffect(() => {
    const container = context.host.container;
    if (container === undefined) return;
    const over = (event: DragEvent) => event.preventDefault();
    const drop = (event: DragEvent) => {
      event.preventDefault();
      const data = event.dataTransfer?.getData(ASSET_DRAG_TYPE);
      if (data === undefined || data === "") {
        void uploadDropped(context, event.dataTransfer?.files);
        return;
      }
      const payload = JSON.parse(data) as { id: string; type: AssetType; recipe?: string };
      const { id, type } = payload;
      const state = contentStateOf(context);
      const sideScroller = workingSettings(context).perspective === "sideScroller";
      const layer = state.layers.active.value;
      const bounds = container.getBoundingClientRect();
      const point = dropPoint(
        context.host.renderer,
        event.clientX - bounds.left,
        event.clientY - bounds.top,
        editingPlane(sideScroller, LAYER_DEPTHS[layer]),
      );
      if (point === null) return;
      const place = sideScroller ? state.layers.place : undefined;
      if (type === "recipe") {
        const recipe = droppedRecipeName(context.host.world, { ...payload, type });
        if (recipe === null) return state.save.toast(`Unknown Recipe ${id}`);
        const dropped = dropRecipeCommand({
          world: context.host.world,
          recipe,
          point,
          tools: contentTools(),
          reserved: reservedIds(context),
          place,
        });
        context.session.commands.run(dropped.command);
        context.session.selection.set([dropped.uid]);
        return;
      }
      const placed = dropAssetCommand({
        world: context.host.world,
        assetId: id,
        type,
        point,
        tools: contentTools(),
        reserved: reservedIds(context),
        place,
      });
      if (placed === null) return;
      context.session.commands.run(placed.command);
      context.session.selection.set([placed.uid]);
    };
    container.addEventListener("dragover", over);
    container.addEventListener("drop", drop);
    return () => {
      container.removeEventListener("dragover", over);
      container.removeEventListener("drop", drop);
    };
  }, [context]);
}

function AssetsView(props: { readonly context: ContentContext }): VNode {
  const { context } = props;
  const state = contentStateOf(context);
  const [query, setQuery] = useState("");
  const [type, setType] = useState<AssetType | null>(null);
  const [uploads, setUploads] = useState<readonly UploadedAssetInfo[]>([]);
  const [usages, setUsages] = useState<(AssetUsages & { readonly id: string }) | null>(null);
  const [variantOf, setVariantOf] = useState<string | null>(null);
  const [variantName, setVariantName] = useState("");
  useViewportDrop(context);
  useEffect(() => {
    void state.uploads?.list().then(setUploads, () => setUploads([]));
  }, [state.save.toasts.value.length]); // refetch after each toast (uploads report one)
  const items = filterAssets(assetListItems(context.host.assets.manifest, uploads), query, type);
  // Uploaded images load through the uploads client (the blob route needs the access token), as
  // object URLs revoked when the list changes or the panel closes.
  const [imageUrls, setImageUrls] = useState<ReadonlyMap<string, string>>(new Map());
  useEffect(() => {
    const client = state.uploads;
    if (client === null) return;
    let live = true;
    const created: string[] = [];
    const textures = uploads.filter((info) => info.kind === "texture");
    void Promise.all(textures.map(async (info) => {
      try {
        const bytes = await client.fetchFile(`blobs/sha256-${info.sha256}`);
        const url = URL.createObjectURL(new Blob([bytes], { type: info.mediaType }));
        created.push(url);
        return [info.id, url] as const;
      } catch {
        return null; // the row shows its type glyph
      }
    })).then((entries) => {
      if (live) setImageUrls(new Map(entries.filter((entry) => entry !== null)));
    });
    return () => {
      live = false;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [uploads]);
  const uploadUrl = (id: string) => imageUrls.get(id) ?? null;
  const findUsages = (id: string) =>
    setUsages({
      id,
      ...findAssetUsages(
        context.host.world,
        context.host.registry,
        (asset) => context.host.assets.usages(asset),
        id,
      ),
    });
  return (
    <section
      aria-label="Assets"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        // The viewport drop handler on the Game container (an ancestor) would upload it again.
        event.stopPropagation();
        void uploadDropped(context, event.dataTransfer?.files);
      }}
    >
      <PrefabIsolationBar context={context} />
      <div class="toyart-editor-toolbar-row">
        <input
          type="search"
          aria-label="Search Assets"
          placeholder="Search id, alias or file"
          value={query}
          onInput={(event) => setQuery(event.currentTarget.value)}
        />
        <select
          aria-label="Asset type"
          value={type ?? ""}
          onChange={(event) => setType((event.currentTarget.value || null) as AssetType | null)}
        >
          <option value="">All types</option>
          {ASSET_GROUP_ORDER.map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
      </div>
      {groupAssets(items).map((group) => (
        <details key={group.type} open>
          <summary>{group.type} ({group.items.length})</summary>
          <ul class="toyart-editor-list">
            {group.items.map((item) => (
              <AssetRow
                key={item.id}
                item={item}
                renderer={context.host.renderer}
                imageUrl={uploadUrl(item.id)}
                onFindUsages={() => findUsages(item.id)}
                onEditPrefab={() => void editPrefab(context, item.id)}
                onCreateVariant={() => setVariantOf(item.id)}
              />
            ))}
          </ul>
        </details>
      ))}
      <RecipeList context={context} query={query} />
      {usages !== null && (
        <div role="region" aria-label={`Usages of ${usages.id}`}>
          <p>Used by {usages.assets.length} Assets and {usages.entities.length} Entities.</p>
          <ul>
            {usages.assets.map((id) => <li key={id}>{id}</li>)}
            {usages.entities.map((uid) => (
              <li key={uid}>
                <button type="button" onClick={() => context.session.selection.set([uid])}>
                  {uid}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {variantOf !== null && (
        <div
          class="toyart-editor-dialog"
          role="dialog"
          aria-modal="true"
          data-editor-dialog="prompt"
        >
          <label>
            Variant name for {variantOf}
            <input
              type="text"
              value={variantName}
              onInput={(event) => setVariantName(event.currentTarget.value.trim())}
            />
          </label>
          <button
            type="button"
            onClick={() => {
              void createPrefabVariant(context, variantOf, variantName);
              setVariantOf(null);
            }}
          >
            Create
          </button>
          <button type="button" onClick={() => setVariantOf(null)}>Cancel</button>
        </div>
      )}
    </section>
  );
}

/** The asset browser (bottom dock). */
export const ASSETS_PANEL: ContentPanel = {
  name: "assets",
  title: "Assets",
  dock: "bottom",
  render: (context) => <AssetsView context={context} />,
};
