/**
 * The asset browser's list (EDT-07, M08 §14.1): every manifest Asset plus the uploads, grouped by
 * type, with search over id, aliases and file name and a type filter.
 *
 * @module
 */

import type { AssetManifestView, AssetType } from "@toyart/assets";
import { assetTypeOf } from "@toyart/assets";
import type { UploadedAssetInfo } from "../save/seams.ts";

/**
 * Group order of the panel; it names every {@link AssetType} (a test checks it against
 * `ASSET_TYPES`), so no Asset type is left out of the list or the type filter.
 */
export const ASSET_GROUP_ORDER: readonly AssetType[] = [
  "mesh",
  "texture",
  "prefab",
  "level",
  "animationGraph",
  "data",
  "dataTable",
  "recipe",
  "audio",
  "midi",
  "dialogue",
  "worldTransformation",
];

/** One row of the asset browser. */
export interface AssetListItem {
  readonly id: string;
  readonly type: AssetType;
  readonly aliases: readonly string[];
  /** Source or upload file name ("" when unknown). */
  readonly fileName: string;
  /** Folder of the source or imported file ("" at the root, and for uploads); a tag (M22 §10). */
  readonly folder: string;
  /** Content hash; thumbnails are cached by it. */
  readonly hash: string;
  readonly uploaded: boolean;
}

/** One type group. */
export interface AssetGroup {
  readonly type: AssetType;
  readonly items: readonly AssetListItem[];
}

/** The rows of the manifest and the uploads (uploads listed in the manifest are not doubled). */
export function assetListItems(
  manifest: Pick<AssetManifestView, "ids" | "entry">,
  uploads: readonly UploadedAssetInfo[],
): readonly AssetListItem[] {
  const items = new Map<string, AssetListItem>();
  for (const id of manifest.ids()) {
    const entry = manifest.entry(id);
    if (entry === undefined) continue;
    const path = (entry.source?.file ?? entry.file).split("/");
    items.set(id, {
      id,
      type: entry.type,
      aliases: entry.aliases ?? [],
      fileName: path.pop() ?? "",
      folder: path.join("/"),
      hash: entry.hash,
      uploaded: false,
    });
  }
  for (const upload of uploads) {
    const type = assetTypeOf(upload.id) ?? upload.kind;
    const known = items.get(upload.id);
    items.set(upload.id, {
      id: upload.id,
      type,
      aliases: known?.aliases ?? [],
      fileName: upload.fileName,
      folder: known?.folder ?? "",
      hash: `sha256-${upload.sha256}`,
      uploaded: true,
    });
  }
  return [...items.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Items matching `query` (case-insensitive substring of id, an alias or the file name) and `type`. */
export function filterAssets(
  items: readonly AssetListItem[],
  query: string,
  type: AssetType | null,
): readonly AssetListItem[] {
  const needle = query.trim().toLowerCase();
  return items.filter((item) =>
    (type === null || item.type === type) &&
    (needle === "" ||
      [item.id, item.fileName, ...item.aliases].some((text) => text.toLowerCase().includes(needle)))
  );
}

/** The tags of an Item (M22 §10): its aliases and its folder. */
export function assetTags(item: Pick<AssetListItem, "aliases" | "folder">): readonly string[] {
  return item.folder === "" ? item.aliases : [...item.aliases, item.folder];
}

/** Every tag of `items`, sorted, without duplicates. */
export function allAssetTags(items: readonly AssetListItem[]): readonly string[] {
  return [...new Set(items.flatMap((item) => assetTags(item)))].sort();
}

/** The asset grid's filter (M22 §10): search, type chips (empty: all types) and one tag. */
export interface AssetGridFilter {
  readonly query: string;
  readonly types: ReadonlySet<AssetType>;
  readonly tag: string | null;
}

/** Items passing `filter`. */
export function filterAssetGrid(
  items: readonly AssetListItem[],
  filter: AssetGridFilter,
): readonly AssetListItem[] {
  return filterAssets(items, filter.query, null).filter((item) =>
    (filter.types.size === 0 || filter.types.has(item.type)) &&
    (filter.tag === null || assetTags(item).includes(filter.tag))
  );
}

/** Items grouped in {@link ASSET_GROUP_ORDER}; empty groups are left out. */
export function groupAssets(items: readonly AssetListItem[]): readonly AssetGroup[] {
  return ASSET_GROUP_ORDER
    .map((type) => ({ type, items: items.filter((item) => item.type === type) }))
    .filter((group) => group.items.length > 0);
}

/** How a row shows its picture: an image, a rendered thumbnail, or a type glyph. */
export function thumbnailKind(item: AssetListItem): "image" | "render" | "glyph" {
  if (item.type === "texture") return "image";
  if (item.type === "mesh" || item.type === "prefab" || item.type === "recipe") return "render";
  return "glyph";
}
