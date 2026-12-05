/**
 * Content folder scanning and file classification (M04 §11.2 step 1): every file under a Project's
 * content folder except `imported/`, `schemas/`, `README.md` and `assets.manifest.json`, sorted by
 * "/"-separated path, classified by extension.
 *
 * @module
 */

import { ASSET_EXTENSIONS } from "@toyart/assets";

/** What the importer does with a file. */
export type ContentFileKind =
  | "mesh" // .glb, .gltf
  | "texture" // .png, .ktx2, .jpg, .jpeg, .webp
  | "sidecar" // <file>.asset.json
  | "document" // any other .json (the document step decides its format)
  | "audio" // .ogg .mp3 .wav (M14 §4.3)
  | "midi" // .mid .midi: TAE7106, MIDI loading arrives in M15
  | "other"; // anything else: TAE7106 (unsupported 3D formats are TAE7010 before this)

/** Name of the manifest file at the content root. */
export const MANIFEST_FILE = "assets.manifest.json";
/** Folder of import outputs at the content root. */
export const IMPORTED_DIR = "imported";

/** Top-level names the scan skips. */
const SKIPPED_TOP_LEVEL: readonly string[] = [IMPORTED_DIR, "schemas", "README.md", MANIFEST_FILE];
/** MIDI extensions (skipped until M15). */
const MIDI_EXTENSIONS: readonly string[] = [".mid", ".midi"];

/** Classifies a content file by its lower-case name. */
export function classifyContentFile(file: string): ContentFileKind {
  const name = file.toLowerCase();
  if (name.endsWith(".asset.json")) return "sidecar";
  if (ASSET_EXTENSIONS.mesh.some((extension) => name.endsWith(extension))) return "mesh";
  if (ASSET_EXTENSIONS.texture.some((extension) => name.endsWith(extension))) return "texture";
  if (name.endsWith(".json")) return "document";
  if (ASSET_EXTENSIONS.audio.some((extension) => name.endsWith(extension))) return "audio";
  if (MIDI_EXTENSIONS.some((extension) => name.endsWith(extension))) return "midi";
  return "other";
}

/** Every file under `root` (recursive), "/"-separated relative paths. */
async function listFiles(root: URL, prefix: string, out: string[]): Promise<void> {
  for await (const entry of Deno.readDir(new URL(prefix, root))) {
    const path = `${prefix}${entry.name}`;
    if (entry.isDirectory) await listFiles(root, `${path}/`, out);
    else if (entry.isFile) out.push(path);
  }
}

/**
 * The content files of §11.2 step 1, sorted by UTF-16 code units (no locale), or an empty list when
 * the folder does not exist.
 */
export async function scanContent(root: URL): Promise<string[]> {
  const files: string[] = [];
  try {
    await listFiles(root, "", files);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return [];
    throw error;
  }
  return files.filter((file) => !SKIPPED_TOP_LEVEL.includes(file.split("/")[0]))
    .sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}

/** Every file under `root/imported/` ("imported/..." paths, sorted), or [] when absent. */
export async function scanImported(root: URL): Promise<string[]> {
  const files: string[] = [];
  try {
    await listFiles(root, `${IMPORTED_DIR}/`, files);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return [];
    throw error;
  }
  return files.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}

/** Reads a file, or null when it does not exist. */
export async function readFileOrNull(url: URL): Promise<Uint8Array | null> {
  try {
    return await Deno.readFile(url);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return null;
    throw error;
  }
}

/** Writes a file, creating its parent folders. */
export async function writeFileWithParents(url: URL, bytes: Uint8Array): Promise<void> {
  await Deno.mkdir(new URL(".", url), { recursive: true });
  await Deno.writeFile(url, bytes);
}

/** "sha256-" + 64 lower-case hex of `bytes` (crypto.subtle). */
export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>),
  );
  return `sha256-${Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The relative URL path from folder `fromDir` (ending in "/") to `to`, both file: URLs
 * ("../../../schemas/asset-manifest.schema.json").
 */
export function relativeUrlPath(fromDir: URL, to: URL): string {
  const from = fromDir.pathname.split("/").slice(0, -1);
  const target = to.pathname.split("/");
  let common = 0;
  while (
    common < from.length && common < target.length - 1 &&
    from[common].toLowerCase() === target[common].toLowerCase()
  ) common++;
  return `${"../".repeat(from.length - common)}${target.slice(common).join("/")}`;
}

/** True when two byte arrays are equal. */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
