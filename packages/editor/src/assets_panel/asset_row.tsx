/** @jsxImportSource preact */
/**
 * One row of the asset browser: thumbnail, id, and the row's actions (find usages; for Prefabs
 * edit in isolation and create variant). Rows of placeable Assets are draggable into the viewport.
 *
 * @module
 */

import type { AssetType } from "@toyart/assets";
import type { VNode } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { isPlaceable } from "./asset_actions.ts";
import { type AssetListItem, thumbnailKind } from "./asset_list.ts";
import { whenOnScreen } from "./on_screen.ts";
import type { ContentThumbnailTarget } from "../save/seams.ts";
import type { ThumbnailLoader } from "./thumbnail_cache.ts";

/** The drag data type of an Asset dragged from the browser. */
export const ASSET_DRAG_TYPE = "application/x-toyart-asset";

/** Short type glyphs for Assets without a picture. */
const GLYPHS: Readonly<Record<AssetType, string>> = {
  level: "LV",
  animationGraph: "AN",
  data: "{}",
  dataTable: "TB",
  recipe: "RC",
  texture: "TX",
  mesh: "M",
  prefab: "P",
  audio: "AU",
  midi: "MI",
  dialogue: "DG",
  worldTransformation: "WT",
};

/**
 * The tile's picture: an uploaded image, a rendered thumbnail (cached by hash through the
 * loader's session map and the Host's persistent cache), or a glyph. A
 * thumbnail is rendered only once the row is on screen: the panel of a collapsed dock stays
 * mounted, and rendering every Asset's thumbnail there cost seconds of GPU time per thumbnail on a
 * software renderer while nobody could see them.
 */
function Thumbnail(props: {
  readonly item: AssetListItem;
  readonly loader: ThumbnailLoader;
  readonly target: ContentThumbnailTarget | null;
  /** The thumbnail's cache key (`assetThumbnailKey`). */
  readonly thumbnailKey: string;
  readonly size: number;
  readonly imageUrl: string | null;
}): VNode {
  const { item, loader, target, thumbnailKey } = props;
  const [url, setUrl] = useState<string | null>(null);
  const [onScreen, setOnScreen] = useState(false);
  const glyph = useRef<HTMLSpanElement>(null);
  const kind = thumbnailKind(item);
  useEffect(() => {
    if (kind !== "render" || onScreen || glyph.current === null) return;
    return whenOnScreen(glyph.current, () => setOnScreen(true));
  }, [kind, onScreen]);
  useEffect(() => {
    if (kind !== "render" || !onScreen || target === null) return;
    let live = true;
    loader.load(target, thumbnailKey).then(
      (value) => live && setUrl(value),
      () => {}, // the tile keeps its glyph
    );
    return () => void (live = false);
  }, [thumbnailKey, onScreen]);
  const src = kind === "image" ? props.imageUrl : url;
  return src === null
    ? (
      <span ref={glyph} class="toyart-editor-glyph" aria-hidden="true">
        {GLYPHS[item.type] ?? "?"}
      </span>
    )
    : (
      <img
        class="toyart-editor-thumbnail"
        src={src}
        alt=""
        width={props.size}
        height={props.size}
      />
    );
}

/** A tile (grid) or row (list) with its actions. */
export function AssetRow(props: {
  readonly item: AssetListItem;
  readonly loader: ThumbnailLoader;
  /** What the thumbnail draws (null: the type glyph). */
  readonly target: ContentThumbnailTarget | null;
  /** The thumbnail's cache key (`assetThumbnailKey` with the Asset's dependencies). */
  readonly thumbnailKey: string;
  /** Thumbnail size in px. */
  readonly size: number;
  /** Image URL of an uploaded texture, else null. */
  readonly imageUrl: string | null;
  readonly onFindUsages: () => void;
  readonly onEditPrefab: () => void;
  readonly onCreateVariant: () => void;
}): VNode {
  const { item } = props;
  return (
    <li
      class="tae-asset-tile"
      data-asset-type={item.type}
      draggable={isPlaceable(item.type) || item.type === "recipe"}
      onDragStart={(event) =>
        event.dataTransfer?.setData(
          ASSET_DRAG_TYPE,
          JSON.stringify({ id: item.id, type: item.type }),
        )}
      title={item.fileName}
    >
      <Thumbnail
        item={item}
        loader={props.loader}
        target={props.target}
        thumbnailKey={props.thumbnailKey}
        size={props.size}
        imageUrl={props.imageUrl}
      />
      <span>{item.id}</span>
      {item.uploaded && <span class="toyart-editor-badge">uploaded</span>}
      <button type="button" data-editor-action="editor.findUsages" onClick={props.onFindUsages}>
        Find usages
      </button>
      {item.type === "prefab" && (
        <>
          <button type="button" data-editor-action="editor.editPrefab" onClick={props.onEditPrefab}>
            Edit
          </button>
          <button
            type="button"
            data-editor-action="editor.createVariant"
            onClick={props.onCreateVariant}
          >
            Create variant
          </button>
        </>
      )}
    </li>
  );
}
