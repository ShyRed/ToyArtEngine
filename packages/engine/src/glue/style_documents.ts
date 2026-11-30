/**
 * Style Preset documents (M08 §15.1, EDT-16): the editor's "Save as Style Preset" writes
 * `data.style-<name>`, a `stylePreset` Data Document. At Game start, and whenever such a document
 * changes, the engine registers its preset under `preset.id`, so Levels can name it in a blend.
 *
 * A changed preset whose id is already registered with a different value cannot be replaced in a
 * running Game (TAE4013, M03 §4.7): that is logged and applies after a reload.
 *
 * Internal module.
 *
 * @module
 */

import { getLogger, isToyArtError, type Unsubscribe } from "@toyart/core";
import type { AssetRegistry, DocumentEnvelope } from "@toyart/assets";
import type { StylePreset, StyleRegistry } from "@toyart/style";

/** Asset ID prefix of Style Preset documents. */
export const STYLE_DOCUMENT_PREFIX = "data.style-";

/** A `stylePreset` Data Document (the format `@toyart/style` defines). */
interface StylePresetDocumentLike extends DocumentEnvelope {
  readonly preset?: StylePreset;
}

const log = getLogger("engine");

/** Loads one `data.style-*` document and registers its preset; problems are logged. */
async function registerOne(
  assets: AssetRegistry,
  styles: StyleRegistry,
  id: string,
): Promise<void> {
  try {
    const document = await assets.document<StylePresetDocumentLike>(id);
    if (document.type !== "stylePreset" || document.preset === undefined) {
      log.warn(`${id} is not a stylePreset document; it was not registered as a Style Preset.`);
      return;
    }
    styles.registerPreset(structuredClone(document.preset) as StylePreset);
  } catch (error) {
    log.warn(
      isToyArtError(error)
        ? error
        : `The Style Preset document ${id} was not registered: ${
          error instanceof Error ? error.message : String(error)
        }`,
    );
  }
}

/** Every `data.style-*` id of the current manifest. */
export function styleDocumentIds(ids: readonly string[]): string[] {
  return ids.filter((id) => id.startsWith(STYLE_DOCUMENT_PREFIX));
}

/** Registers every `data.style-*` document of the manifest (after `assets.ready`). */
export async function registerStyleDocuments(
  assets: AssetRegistry,
  styles: StyleRegistry,
): Promise<void> {
  try {
    await assets.ready;
  } catch {
    return; // the missing manifest is reported by the registry itself
  }
  for (const id of styleDocumentIds(assets.manifest.ids())) {
    await registerOne(assets, styles, id);
  }
}

/** Registers a `data.style-*` document again whenever the manifest adds or changes it. */
export function watchStyleDocuments(assets: AssetRegistry, styles: StyleRegistry): Unsubscribe {
  return assets.onChange((change) => {
    if (change.kind === "removed" || !change.id.startsWith(STYLE_DOCUMENT_PREFIX)) return;
    void registerOne(assets, styles, change.id);
  });
}
