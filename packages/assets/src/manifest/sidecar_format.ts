/**
 * Asset sidecars (`assetSidecar` v1, `<file>.asset.json`, M04 §10.2a): the committed home of a
 * binary source's Asset ID and import settings. Tool-only: never served or loaded at runtime.
 *
 * @module
 */

import { field } from "@toyart/core";
import type { AssetId } from "../asset_id.ts";
import { defineDocumentFormat, type DocumentFormat } from "../documents/document_format.ts";
import type { DocumentEnvelope } from "../documents/envelope.ts";
import {
  type AudioImportBlock,
  importSettingsField,
  type MeshImportSettings,
  type TextureImportSettings,
} from "./import_settings.ts";
import { checkSidecarBody } from "./manifest_rules.ts";

/** A sidecar document. */
export interface AssetSidecarDocument extends DocumentEnvelope {
  readonly type: "assetSidecar";
  readonly formatVersion: 1;
  /** The binary source's Asset ID. Written once on first import; edit it only to rename the Asset on purpose. */
  readonly asset: AssetId;
  /** Former IDs after a deliberate rename (move the old `asset` value here); they keep resolving (TAE7013). */
  readonly aliases?: readonly AssetId[];
  /** Import settings; absent = defaults (§10.3 MeshImportSettings / TextureImportSettings; audio: `{ audio }`, M14 §4.2). */
  readonly import?: Partial<MeshImportSettings> | Partial<TextureImportSettings> | AudioImportBlock;
}

/** The `assetSidecar` format (v1). */
export const assetSidecarFormat: DocumentFormat<AssetSidecarDocument> = defineDocumentFormat<
  AssetSidecarDocument
>({
  type: "assetSidecar",
  formatVersion: 1,
  doc: "The Asset ID and import settings of one binary source file, committed next to it.",
  fileSuffix: ".asset.json",
  fields: {
    asset: field.assetId(undefined, { doc: "The binary source's Asset ID." }),
    aliases: field.optional(
      field.list(field.assetId(), { maxLength: 64, doc: "Former IDs after a deliberate rename." }),
    ),
    import: field.optional(importSettingsField()),
  },
  migrations: [],
  validate(body, _ctx, problems) {
    checkSidecarBody(body, problems);
  },
});

/** "source/char-windup-toy.glb" -> "source/char-windup-toy.glb.asset.json". */
export function sidecarFileOf(sourceFile: string): string {
  return `${sourceFile.replaceAll("\\", "/")}.asset.json`;
}
