/**
 * `deno task assets:generate`: writes the procedural toy sources of M04 §11.6 (raw GLBs, the
 * Draco crate and its sidecar, the felt-dots PNG, the render fixture's raw source) and the sound
 * garden's audio of M14 §17.1 (`garden-bed.wav`, `garden-music.wav` and their sidecars) and the
 * music box content of M15 §12.1 (two MIDI tunes, four stems and their sidecars). Same input, same
 * bytes; `--check` compares the committed files instead of writing (exit 1 on a
 * difference).
 *
 * Usage: deno run --allow-read --allow-write --allow-env tools/assets/toys/generate_toys.ts [--check]
 *
 * @module
 */

import { NodeIO } from "@gltf-transform/core";
import { KHRDracoMeshCompression } from "@gltf-transform/extensions";
import { formatDocument } from "@toyart/assets";
import { encodePng } from "../../visual/png_encode.ts";
import { dracoEncoderModule } from "../draco_modules.ts";
import { generateGardenAudio } from "./garden_audio.ts";
import { generateMusicBoxContent } from "./music_box_content.ts";
import { buildToyDocument, type ToyModel } from "./toy_document.ts";
import { type MeshToySpec, TOY_SPECS } from "./toy_specs.ts";

/** One generated file: path relative to the repository root and its bytes. */
export interface GeneratedFile {
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** The repository root (this file lives in tools/assets/toys/). */
export const REPOSITORY_ROOT: URL = new URL("../../../", import.meta.url);

/** Draco encoder settings: gltf-transform's `draco()` defaults with the edgebreaker method. */
const DRACO_OPTIONS = {
  method: KHRDracoMeshCompression.EncoderMethod.EDGEBREAKER,
  encodeSpeed: 5,
  decodeSpeed: 5,
  quantizationBits: { POSITION: 14, NORMAL: 10, COLOR: 8, TEX_COORD: 12, GENERIC: 12 },
  quantizationVolume: "mesh" as const,
};

/** The raw GLB bytes of a toy model (optionally Draco-compressed). */
export async function toyGlb(model: ToyModel, draco = false): Promise<Uint8Array> {
  const document = buildToyDocument(model);
  if (!draco) return await new NodeIO().writeBinary(document);
  document.createExtension(KHRDracoMeshCompression).setRequired(true)
    .setEncoderOptions(DRACO_OPTIONS);
  const io = new NodeIO().registerExtensions([KHRDracoMeshCompression])
    .registerDependencies({ "draco3d.encoder": await dracoEncoderModule() });
  return await io.writeBinary(document);
}

/** "$schema" of a sidecar at `sidecarPath` (repository-relative): the repository's schemas/ folder. */
export function sidecarSchemaPath(sidecarPath: string): string {
  const depth = sidecarPath.split("/").length - 1;
  return `${"../".repeat(depth)}schemas/asset-sidecar.schema.json`;
}

/** The canonical sidecar text the generator writes next to a mesh. */
function sidecarText(spec: MeshToySpec): string | null {
  if (spec.sidecar === undefined) return null;
  const path = `${spec.output}.asset.json`;
  return formatDocument({
    $schema: sidecarSchemaPath(path),
    type: "assetSidecar",
    formatVersion: 1,
    asset: spec.sidecar.asset,
    ...(spec.sidecar.import === undefined ? {} : { import: spec.sidecar.import }),
  } as never);
}

/**
 * Every generated file, in TOY_SPECS order (sidecars right after their mesh), then the garden audio,
 * then the music box tunes and stems.
 */
export async function generateToys(): Promise<GeneratedFile[]> {
  const files: GeneratedFile[] = [];
  for (const spec of TOY_SPECS) {
    if (spec.kind === "png") {
      files.push({ path: spec.output, bytes: await encodePng(spec.image()) });
      continue;
    }
    files.push({ path: spec.output, bytes: await toyGlb(spec.model(), spec.draco === true) });
    const sidecar = sidecarText(spec);
    if (sidecar !== null) {
      files.push({
        path: `${spec.output}.asset.json`,
        bytes: new TextEncoder().encode(sidecar),
      });
    }
  }
  for (
    const audio of [
      ...generateGardenAudio(sidecarSchemaPath),
      ...generateMusicBoxContent(sidecarSchemaPath),
    ]
  ) {
    files.push({ path: audio.path, bytes: audio.bytes });
    files.push({ path: audio.sidecarPath, bytes: new TextEncoder().encode(audio.sidecarText) });
  }
  return files;
}

/** True when two byte arrays are equal. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

/** Reads a file, or null when it does not exist. */
async function readOrNull(url: URL): Promise<Uint8Array | null> {
  try {
    return await Deno.readFile(url);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

/** Writes (or with `check` compares) every generated file under `root`; returns the changed paths. */
export async function writeToys(root: URL, check: boolean): Promise<string[]> {
  const changed: string[] = [];
  for (const file of await generateToys()) {
    const url = new URL(file.path, root);
    const current = await readOrNull(url);
    if (current !== null && sameBytes(current, file.bytes)) continue;
    changed.push(file.path);
    if (check) continue;
    await Deno.mkdir(new URL(".", url), { recursive: true });
    await Deno.writeFile(url, file.bytes);
  }
  return changed;
}

if (import.meta.main) {
  const check = Deno.args.includes("--check");
  const changed = await writeToys(REPOSITORY_ROOT, check);
  if (check && changed.length > 0) {
    console.error(
      `assets:generate --check: ${changed.length} file(s) differ from the generator: ${
        changed.join(", ")
      }. Run \`deno task assets:generate\` and commit the result.`,
    );
    Deno.exit(1);
  }
  console.log(
    check
      ? "assets:generate --check: every generated file is up to date."
      : `assets:generate: ${changed.length} file(s) written.`,
  );
}
