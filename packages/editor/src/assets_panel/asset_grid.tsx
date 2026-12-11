/** @jsxImportSource preact */
/**
 * The asset browser grid (EDT-31, M22 §10): search, type chips and a tag filter (aliases and
 * folder), a grid/list toggle and a tile size slider (64–160 px), both kept in the Workspace
 * State. Tiles are {@link AssetRow}s: draggable into the viewport (the M08 drop flow), with
 * thumbnails rendered only on screen and cached through the Host's `thumbnailCache`.
 *
 * @module
 */

import type { AssetType } from "@toyart/assets";
import type { GeneratorRegistry } from "@toyart/procgen";
import type { VNode } from "preact";
import { useState } from "preact/hooks";
import type { ContentContext } from "../save/seams.ts";
import { IconButton } from "../ui/icon_button.tsx";
import {
  MAX_ASSET_TILE_PX,
  MIN_ASSET_TILE_PX,
  type WorkspaceAssetsView,
} from "../workspace/workspace_state.ts";
import {
  allAssetTags,
  ASSET_GROUP_ORDER,
  type AssetListItem,
  filterAssetGrid,
} from "./asset_list.ts";
import { AssetRow } from "./asset_row.tsx";
import {
  assetThumbnailKey,
  recipeGeneratorTag,
  thumbnailDependencies,
  thumbnailLoaderFor,
  thumbnailTarget,
} from "./thumbnail_cache.ts";
import { droppedRecipeName, recipeLibraryOf } from "../recipes/recipe_list.tsx";

/** Props of {@link AssetGrid}. */
export interface AssetGridProps {
  readonly context: ContentContext;
  readonly items: readonly AssetListItem[];
  /** The grid/list choice and tile size (Workspace State). */
  readonly view: WorkspaceAssetsView;
  readonly onView: (view: Partial<WorkspaceAssetsView>) => void;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly imageUrl: (id: string) => string | null;
  readonly onFindUsages: (id: string) => void;
  readonly onEditPrefab: (id: string) => void;
  readonly onCreateVariant: (id: string) => void;
}

/** The filters, the view switches and the tiles. */
export function AssetGrid(props: AssetGridProps): VNode {
  const { context, items, view } = props;
  const [types, setTypes] = useState<ReadonlySet<AssetType>>(new Set());
  const [tag, setTag] = useState<string | null>(null);
  const present = ASSET_GROUP_ORDER.filter((type) => items.some((item) => item.type === type));
  const shown = filterAssetGrid(items, { query: props.query, types, tag });
  const loader = thumbnailLoaderFor(context.host.renderer, context.host.thumbnailCache);
  const recipeName = (id: string) => droppedRecipeName(context.host.world, { id, type: "recipe" });
  const recipeGenerator = (id: string) => {
    const world = context.host.world;
    const library = recipeLibraryOf(world);
    const name = recipeName(id);
    const hasGenerators = world.registry.resources().some((r) => r.name === "generators");
    if (library === null || name === null || !hasGenerators) return null;
    return recipeGeneratorTag(library, world.resource("generators") as GeneratorRegistry, name);
  };
  const toggleType = (type: AssetType) => {
    const next = new Set(types);
    if (!next.delete(type)) next.add(type);
    setTypes(next);
  };
  return (
    <div class="tae-asset-browser">
      <div class="tae-asset-filters">
        <input
          type="search"
          aria-label="Search Assets"
          placeholder="Search id, alias or file"
          value={props.query}
          onInput={(event) => props.onQuery(event.currentTarget.value)}
        />
        <div role="group" aria-label="Asset types" class="tae-asset-filters">
          {present.map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={types.has(type)}
              onClick={() => toggleType(type)}
            >
              {type}
            </button>
          ))}
        </div>
        <select
          aria-label="Asset tag"
          value={tag ?? ""}
          onChange={(event) => setTag(event.currentTarget.value || null)}
        >
          <option value="">All tags</option>
          {allAssetTags(items).map((value) => <option key={value} value={value}>{value}</option>)}
        </select>
        <IconButton
          icon={view.view === "grid" ? "list" : "grid"}
          label={view.view === "grid" ? "Show as list" : "Show as grid"}
          onClick={() => props.onView({ view: view.view === "grid" ? "list" : "grid" })}
        />
        {view.view === "grid"
          ? (
            <input
              type="range"
              aria-label="Tile size"
              min={MIN_ASSET_TILE_PX}
              max={MAX_ASSET_TILE_PX}
              step={8}
              value={view.tile}
              onInput={(event) => props.onView({ tile: Number(event.currentTarget.value) })}
            />
          )
          : null}
      </div>
      <ul
        class={view.view === "grid" ? "tae-asset-grid" : "tae-asset-list"}
        aria-label="Asset tiles"
        style={{ "--tae-tile": `${view.tile}px` }}
      >
        {shown.map((item) => (
          <AssetRow
            key={item.id}
            item={item}
            loader={loader}
            target={thumbnailTarget(item, recipeName)}
            thumbnailKey={assetThumbnailKey(
              item,
              thumbnailDependencies(item, context.host.assets.manifest, recipeGenerator),
            )}
            size={view.view === "grid" ? view.tile : 32}
            imageUrl={props.imageUrl(item.id)}
            onFindUsages={() => props.onFindUsages(item.id)}
            onEditPrefab={() => props.onEditPrefab(item.id)}
            onCreateVariant={() => props.onCreateVariant(item.id)}
          />
        ))}
      </ul>
      {shown.length === 0 ? <p>No Assets match.</p> : null}
    </div>
  );
}
