/**
 * Unsupported 3D formats (AST-14, M04 §10.2): rejected at import and at registration with TAE7010
 * and step-by-step glTF conversion text.
 *
 * @module
 */

import { assetsErrors } from "./assets_errors.ts";

/** The conversion steps every unsupported mesh format shares. */
const BLENDER_STEPS =
  'Open or import it in Blender 4.x, then File > Export > glTF 2.0 (.glb) with Format "glTF Binary", "+Y Up" on, transforms applied and Meshopt compression off; save the .glb in the content folder\'s source/ folder.';

/** Extension -> one-paragraph conversion guide. */
export const UNSUPPORTED_FORMATS: Readonly<Record<string, string>> = Object.freeze({
  ".fbx": `FBX: ${BLENDER_STEPS}`,
  ".obj": `OBJ: ${BLENDER_STEPS}`,
  ".dae": `Collada (DAE): ${BLENDER_STEPS}`,
  ".3ds": `3DS: ${BLENDER_STEPS}`,
  ".blend":
    `Blender files: open the file in Blender 4.x, then File > Export > glTF 2.0 (.glb) with Format "glTF Binary", "+Y Up" on, transforms applied and Meshopt compression off.`,
  ".max": `3ds Max scenes: export FBX from 3ds Max, then ${BLENDER_STEPS}`,
  ".stl": `STL: ${BLENDER_STEPS}`,
  ".ply": `PLY: ${BLENDER_STEPS}`,
  ".usd": `USD: ${BLENDER_STEPS}`,
  ".usda": `USD (ASCII): ${BLENDER_STEPS}`,
  ".usdc": `USD (binary): ${BLENDER_STEPS}`,
  ".usdz": `USDZ: ${BLENDER_STEPS}`,
});

/** Throws TAE7010 naming the file, why glTF/GLB is the only mesh format (ADR 0018) and the conversion steps. */
export function checkSupportedFile(file: string): void {
  const lower = file.toLowerCase();
  for (const [extension, steps] of Object.entries(UNSUPPORTED_FORMATS)) {
    if (!lower.endsWith(extension)) continue;
    throw assetsErrors.unsupportedAssetFormat({
      file,
      format: extension.slice(1).toUpperCase(),
      steps,
    });
  }
}
