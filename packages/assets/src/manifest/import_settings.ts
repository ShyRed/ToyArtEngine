/**
 * Import settings of binary Assets (M04 §10.3): the shapes the sidecar's `import` and the
 * manifest entry's resolved `import` follow, and the shared field schema of both.
 *
 * @module
 */

import { field } from "@toyart/core";
import { type AudioImportSettings, audioImportSettingsField } from "./audio_settings.ts";

/** Audio import settings as they appear under `import` (M14 §4.2): `{ audio: { ... } }`. */
export interface AudioImportBlock {
  readonly audio: AudioImportSettings;
}

/** Mesh import settings. */
export interface MeshImportSettings {
  /** keep: copy as is (Draco test fixture). */
  readonly compression: "meshopt" | "keep";
  readonly textures: "etc1s" | "uastc" | "keep";
}

/** Texture import settings. */
export interface TextureImportSettings {
  /** color: sRGB ETC1S; normal/data: linear UASTC + zstd. */
  readonly usage: "color" | "normal" | "data";
  /** Default true. */
  readonly mipmaps: boolean;
}

/**
 * Internal: the field schema of an `import` object. Mesh, texture and audio settings share one object
 * whose keys are all optional; the formats' `validate` checks that the keys fit the Asset's type.
 */
export function importSettingsField() {
  return field.object({
    compression: field.optional(
      field.enum(["meshopt", "keep"], { doc: "Mesh: meshopt (default) or keep (copy as is)." }),
    ),
    textures: field.optional(
      field.enum(["etc1s", "uastc", "keep"], { doc: "Mesh: how embedded images are encoded." }),
    ),
    usage: field.optional(
      field.enum(["color", "normal", "data"], {
        doc: "Texture: color (sRGB ETC1S) or normal/data (linear UASTC + zstd).",
      }),
    ),
    mipmaps: field.optional(field.boolean({ default: true, doc: "Texture: generate mipmaps." })),
    audio: field.optional(audioImportSettingsField()),
  }, {
    doc: "Import settings (mesh: compression, textures; texture: usage, mipmaps; audio: audio).",
  });
}
