/**
 * The asset browser's logic (M08 §14.1): list, search, groups, drops, usages and uploads.
 *
 * @module
 */

import { assertEquals } from "@std/assert";
import {
  ASSET_TYPES,
  type AssetManifestDocument,
  type AssetManifestEntry,
  type AssetSource,
} from "@toyart/assets";
import { defineComponent, definePlugin, field } from "@toyart/core";
import { type EntityDocument, PrefabInstance } from "@toyart/world";
import { liveEntity } from "../prefab_editing/create_prefab.ts";
import { fakeCommandFactories, fakePrefabTools } from "../prefab_editing/fake_commands.ts";
import type { ProjectAssetsClient, UploadedAssetInfo } from "../save/seams.ts";
import { loadTestLevel, testLevel, testWorld } from "../save/test_world.ts";
import { dropAssetCommand, droppedEntry, findAssetUsages, uploadFiles } from "./asset_actions.ts";
import {
  ASSET_GROUP_ORDER,
  type AssetListItem,
  assetListItems,
  filterAssets,
  groupAssets,
  thumbnailKind,
} from "./asset_list.ts";
import { dropPoint, editingPlane, rayPlanePoint } from "./viewport_drop.ts";

const entries: Record<string, Partial<AssetManifestEntry>> = {
  "mesh.toy-car": { type: "mesh", file: "imported/mesh.toy-car.glb", hash: "sha256-a" },
  "texture.star": {
    type: "texture",
    file: "imported/texture.star.ktx2",
    hash: "sha256-b",
    source: { file: "source/star.png", hash: "sha256-c" },
    aliases: ["texture.old-star"],
  },
  "prefab.crate": { type: "prefab", file: "prefabs/crate.prefab.json", hash: "sha256-d" },
};
const manifest = {
  ids: () => Object.keys(entries).sort(),
  entry: (id: string) => entries[id] as AssetManifestEntry | undefined,
};
const upload: UploadedAssetInfo = {
  id: "texture.photo",
  kind: "texture",
  mediaType: "image/png",
  fileName: "photo.png",
  sha256: "ff",
  size: 10,
  createdAt: "2026-11-30T00:00:00Z",
};

Deno.test("the list merges manifest and uploads; search covers ids, aliases and file names", () => {
  const items = assetListItems(manifest, [upload]);
  assertEquals(items.map((item) => [item.id, item.uploaded]), [
    ["mesh.toy-car", false],
    ["prefab.crate", false],
    ["texture.photo", true],
    ["texture.star", false],
  ]);
  assertEquals(filterAssets(items, "OLD-star", null).map((item) => item.id), ["texture.star"]);
  assertEquals(filterAssets(items, "star.png", null).map((item) => item.id), ["texture.star"]);
  assertEquals(filterAssets(items, "", "texture").length, 2);
  assertEquals(groupAssets(items).map((group) => group.type), ["mesh", "texture", "prefab"]);
  assertEquals(items.map(thumbnailKind), ["render", "render", "image", "image"]);
});

Deno.test("the panel groups every Asset type, midi included", () => {
  assertEquals([...ASSET_GROUP_ORDER].sort(), [...ASSET_TYPES].sort());
  assertEquals(new Set(ASSET_GROUP_ORDER).size, ASSET_GROUP_ORDER.length);
  const tune: AssetListItem = {
    id: "midi.shop-tune",
    type: "midi",
    aliases: [],
    fileName: "shop-tune.mid",
    folder: "",
    hash: "sha256-0",
    uploaded: false,
  };
  assertEquals(groupAssets([tune]).map((group) => group.type), ["midi"]);
  assertEquals(thumbnailKind(tune), "glyph");
});

Deno.test("a drop spawns a snapped instance or model Entity with an allocated Stable ID", () => {
  const world = testWorld([definePlugin({ name: "dropTest", components: [PrefabInstance] })]);
  const tools = { ...fakeCommandFactories(), ...fakePrefabTools() };
  const drop = dropAssetCommand({
    world,
    assetId: "prefab.crate",
    type: "prefab",
    point: { x: 1.13, y: 0.02, z: -2.4 },
    tools,
  })!;
  assertEquals(drop.uid, "crate-1");
  drop.command.do(world);
  assertEquals(liveEntity(world, "crate-1")?.transform?.position, { x: 1.25, y: 0, z: -2.5 });
  assertEquals(
    droppedEntry("car-1", "mesh.toy-car", "mesh", { x: 0.1, y: 0, z: 0.9 }),
    {
      id: "car-1",
      transform: { position: { x: 0, y: 0, z: 1 } },
      model: { asset: "mesh.toy-car" },
    } as unknown as EntityDocument,
  );
  assertEquals(
    dropAssetCommand({
      world,
      assetId: "level.a",
      type: "level",
      point: { x: 0, y: 0, z: 0 },
      tools,
    }),
    null,
  );
});

Deno.test("find usages lists manifest usages and the Entities that name the Asset", () => {
  const Wheel = defineComponent("editorWheel", {
    doc: "Test Component.",
    fields: { mesh: field.assetId("mesh") },
  });
  const world = testWorld([definePlugin({ name: "usageTest", components: [Wheel] })]);
  loadTestLevel(
    world,
    testLevel(world, [
      { id: "car", editorWheel: { mesh: "mesh.toy-car" } },
      { id: "bike", editorWheel: { mesh: "mesh.bike" } },
    ] as unknown as EntityDocument[]),
  );
  const usages = findAssetUsages(world, world.registry, () => ["prefab.garage"], "mesh.toy-car");
  assertEquals(usages, { assets: ["prefab.garage"], entities: ["car"] });
});

Deno.test("uploads continue past a rejected file and merge the uploads manifest", async () => {
  const merged: AssetManifestDocument[] = [];
  const client: ProjectAssetsClient = {
    list: () => Promise.resolve([]),
    upload: (_blob, name) =>
      name === "bad.bmp"
        ? Promise.reject(new Error("TAE8810 unsupported media type"))
        : Promise.resolve({ ...upload, fileName: name }),
    manifest: () =>
      Promise.resolve(
        {
          type: "assetManifest",
          formatVersion: 1,
          importer: 1,
          assets: {},
        } as const,
      ),
    fetchFile: () => Promise.resolve(new ArrayBuffer(0)),
  };
  const report = await uploadFiles({
    client,
    files: [{ blob: new Blob(["x"]), name: "bad.bmp" }, { blob: new Blob(["y"]), name: "a.png" }],
    registry: { mergeManifest: (document) => void merged.push(document) },
    source: {} as AssetSource,
  });
  assertEquals(report.uploaded.map((info) => info.fileName), ["a.png"]);
  assertEquals(report.errors, ["TAE9608 Upload failed: bad.bmp: TAE8810 unsupported media type"]);
  assertEquals(merged.length, 1);
});

Deno.test("drops land on the picked point, else on the editing plane", () => {
  const down = { origin: { x: 1, y: 10, z: 2 }, direction: { x: 0, y: -1, z: 0 } };
  const renderer = {
    screenRay: (_x: number, _y: number, out: typeof down) => {
      out.origin = { ...down.origin };
      out.direction = { ...down.direction };
      return true;
    },
  };
  assertEquals(dropPoint(renderer, 0, 0, editingPlane(false, 0)), { x: 1, y: 0, z: 2 });
  assertEquals(dropPoint(renderer, 0, 0, editingPlane(true, -6)), null, "parallel to XY");
  const picked = { ...renderer, pick: () => ({ point: { x: 5, y: 1, z: 5 } }) };
  assertEquals(dropPoint(picked, 0, 0, editingPlane(false, 0)), { x: 5, y: 1, z: 5 });
  assertEquals(
    rayPlanePoint(
      { origin: { x: 0, y: 0, z: 10 }, direction: { x: 0, y: 0, z: -1 } },
      editingPlane(true, -6),
    ),
    { x: 0, y: 0, z: -6 },
  );
});
