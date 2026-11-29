/**
 * Reads `extensionsUsed` from a GLB (or glTF JSON) file without parsing the rest (M04 §12.2), so
 * the `mesh` loader imports the Meshopt, Draco and KTX2 addons only for files that need them. Pure.
 *
 * @module
 */

/** The GLB magic number "glTF" (little-endian). */
const GLB_MAGIC = 0x46546c67;
/** Chunk type "JSON". */
const CHUNK_JSON = 0x4e4f534a;

/** The glTF extensions a GLB or glTF file declares in `extensionsUsed` (empty when unreadable). */
export function gltfExtensionsUsed(bytes: ArrayBuffer): readonly string[] {
  const json = gltfJsonText(bytes);
  if (json === null) return [];
  try {
    const parsed = JSON.parse(json) as { extensionsUsed?: unknown };
    const used = parsed.extensionsUsed;
    return Array.isArray(used) ? used.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}

/** The JSON text of a GLB's first chunk, or the whole file for a glTF JSON file. */
function gltfJsonText(bytes: ArrayBuffer): string | null {
  if (bytes.byteLength < 20) return null;
  const view = new DataView(bytes);
  const decoder = new TextDecoder();
  if (view.getUint32(0, true) !== GLB_MAGIC) return decoder.decode(new Uint8Array(bytes));
  const length = view.getUint32(12, true);
  if (view.getUint32(16, true) !== CHUNK_JSON || 20 + length > bytes.byteLength) return null;
  return decoder.decode(new Uint8Array(bytes, 20, length));
}
