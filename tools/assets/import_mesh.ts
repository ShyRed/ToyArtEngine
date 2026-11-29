/**
 * Mesh import (M04 §11.2 step 4, §11.3): read with gltf-transform (all extensions, Draco decoder
 * registered), enforce the §11.4 rules, extract `MeshMeta`, then unless `compression: "keep"`
 * re-encode embedded images as KTX2 (`KHR_texture_basisu`) and run the vendored `dedup()`,
 * `prune({ keepAttributes: true })`, `meshopt({ level: "medium", ... })` (meshopt reorders and
 * quantizes itself). `keepAttributes` keeps UVs that no glTF material references: a Prefab binds
 * textures at runtime (`model.texture`), so a GLB without textures still needs its UVs.
 *
 * @module
 */

import { type Document, type ILogger, NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS, KHRTextureBasisu } from "@gltf-transform/extensions";
import { assetsErrors, type MeshImportSettings, type MeshMeta } from "@toyart/assets";
import type { ToyArtError } from "@toyart/core";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import { dracoDecoderModule } from "./draco_modules.ts";
import { encodeKtx2 } from "./import_texture.ts";
import { extractMeshMeta } from "./mesh_meta.ts";
import { assertMeshRules, type RuleFinding } from "./mesh_rules.ts";
import { quietEncode } from "./quiet_stdout.ts";
import { getTextureColorSpace } from "./vendor/gltf_transform/get_texture_color_space.ts";
import { dedup, meshopt, prune } from "./vendor/gltf_transform/mod.ts";

/** Mesh import defaults (a sidecar's `import` overrides them per key). */
export const DEFAULT_MESH_IMPORT: MeshImportSettings = Object.freeze({
  compression: "meshopt",
  textures: "etc1s",
});

/** The resolved settings: the sidecar's keys over the defaults (only mesh keys are read). */
export function resolveMeshSettings(
  partial: Partial<MeshImportSettings> | undefined,
): MeshImportSettings {
  return {
    compression: partial?.compression ?? DEFAULT_MESH_IMPORT.compression,
    textures: partial?.textures ?? DEFAULT_MESH_IMPORT.textures,
  };
}

/** The exact meshopt settings of §11.3. */
export const MESHOPT_SETTINGS = Object.freeze({
  level: "medium" as const,
  quantizePosition: 14,
  quantizeNormal: 10,
  quantizeTexcoord: 12,
  quantizeWeight: 8,
});

/** What a mesh import produces. */
export interface MeshImportResult {
  /** The output GLB (the source bytes unchanged with `compression: "keep"`). */
  readonly bytes: Uint8Array;
  readonly meta: MeshMeta;
  /** Rule warnings and infos (errors throw TAE7101). */
  readonly findings: readonly RuleFinding[];
  /** Other warnings (embedded images that stay unconverted). */
  readonly warnings: readonly ToyArtError[];
}

/** A NodeIO that reads every extension (Draco included) and writes Meshopt. */
export async function createImportIO(): Promise<NodeIO> {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    "draco3d.decoder": await dracoDecoderModule(),
    "meshopt.encoder": MeshoptEncoder,
    "meshopt.decoder": MeshoptDecoder,
  });
}

/** A gltf-transform logger that keeps warnings and errors and drops the rest. */
function collectingLogger(messages: string[]): ILogger {
  return {
    debug() {},
    info() {},
    warn: (text: string) => messages.push(text),
    error: (text: string) => messages.push(text),
  };
}

/** Re-encodes every embedded PNG as KTX2 by its color space (color: ETC1S or UASTC; data: UASTC). */
async function encodeEmbeddedImages(
  document: Document,
  file: string,
  settings: MeshImportSettings,
  warnings: ToyArtError[],
): Promise<void> {
  let converted = false;
  for (const texture of document.getRoot().listTextures()) {
    const image = texture.getImage();
    const mime = texture.getMimeType();
    if (image === null || mime === "image/ktx2") continue;
    const label = `${file}#${texture.getName() || texture.getURI() || "texture"}`;
    if (mime !== "image/png") {
      warnings.push(assetsErrors.fileSkipped({
        file: label,
        reason: `embedded ${mime} stays unconverted; embed PNG to get KTX2`,
      }));
      continue;
    }
    const usage = getTextureColorSpace(texture) === "srgb" ? "color" : "data";
    const ktx2 = await encodeKtx2(image, label, usage, true, settings.textures === "uastc");
    texture.setImage(ktx2).setMimeType("image/ktx2");
    if (texture.getURI() !== "") texture.setURI(texture.getURI().replace(/\.[a-z0-9]+$/i, ".ktx2"));
    converted = true;
  }
  if (converted) document.createExtension(KHRTextureBasisu).setRequired(true);
}

/** Reads a source GLB (or self-contained .gltf JSON) with every extension. */
async function readSource(io: NodeIO, bytes: Uint8Array, file: string): Promise<Document> {
  try {
    if (file.toLowerCase().endsWith(".gltf")) {
      const json = JSON.parse(new TextDecoder().decode(bytes));
      return await io.readJSON({ json, resources: {} });
    }
    return await io.readBinary(bytes);
  } catch (error) {
    throw assetsErrors.encoderFailed({
      file,
      step: "read glTF",
      output: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Imports one mesh source (§11.2 step 4). Deterministic: same bytes and settings, same output. */
export async function importMesh(
  bytes: Uint8Array,
  file: string,
  settings: MeshImportSettings,
): Promise<MeshImportResult> {
  const io = await createImportIO();
  const document = await readSource(io, bytes, file);
  const messages: string[] = [];
  document.setLogger(collectingLogger(messages));
  const findings = assertMeshRules(document, file);
  const meta = extractMeshMeta(document);
  const warnings: ToyArtError[] = [];
  if (settings.compression === "keep") return { bytes, meta, findings, warnings };
  if (settings.textures !== "keep") {
    await encodeEmbeddedImages(document, file, settings, warnings);
  }
  document.getRoot().listExtensionsUsed()
    .find((extension) => extension.extensionName === "KHR_draco_mesh_compression")?.dispose();
  const output = await quietEncode(file, "meshopt", async () => {
    await document.transform(
      dedup(),
      prune({ keepAttributes: true }),
      meshopt({ encoder: MeshoptEncoder, ...MESHOPT_SETTINGS }),
    );
    return await io.writeBinary(document);
  });
  const notes: RuleFinding[] = messages.map((message) => ({
    level: "warning",
    path: "gltf-transform",
    message,
  }));
  return { bytes: output, meta, findings: [...findings, ...notes], warnings };
}
