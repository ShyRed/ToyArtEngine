/**
 * The viewport toolbar's previews (M22 §8.1): a Quality preview and a Style preview for the
 * editor's view only. The first preview remembers the Game's value; `restore()` (a Test Run
 * starts, the editor closes) puts it back, so a preview never leaks into play.
 *
 * @module
 */

import type { QualityLevel } from "@toyart/render";
import type { StyleSpec } from "@toyart/style";
import type { EditorHost } from "../host.ts";

/** Previews of one shell. */
export interface ViewPreviews {
  /** Previews a Quality (null: back to the Game's). */
  quality(level: QualityLevel | null): void;
  /** Previews a Style Preset by id (null: back to the Game's style). */
  style(preset: string | null): void;
  /** The previewed Quality and Style Preset, or null. */
  current(): { readonly quality: QualityLevel | null; readonly style: string | null };
  /** Ends both previews. */
  restore(): void;
}

/** Previews over the host's renderer and style. */
export function createViewPreviews(
  host: Pick<EditorHost, "renderer" | "style" | "log">,
): ViewPreviews {
  let gameQuality: QualityLevel | null = null;
  let previewedQuality: QualityLevel | null = null;
  let gameStyle: StyleSpec | null = null;
  let previewedStyle: string | null = null;
  const setQuality = (level: QualityLevel) => {
    host.renderer.setQuality?.(level)?.catch?.((error: unknown) =>
      host.log.warn("The Quality preview failed.", error)
    );
  };
  const setStyle = (spec: StyleSpec) => {
    try {
      host.style.set(spec);
    } catch (error) {
      host.log.warn("The Style preview failed.", error);
    }
  };
  const previews: ViewPreviews = {
    quality(level) {
      if (level === null) {
        if (gameQuality !== null) setQuality(gameQuality);
        gameQuality = null;
        previewedQuality = null;
        return;
      }
      gameQuality ??= host.renderer.quality ?? null;
      previewedQuality = level;
      setQuality(level);
    },
    style(preset) {
      if (preset === null) {
        if (gameStyle !== null) setStyle(gameStyle);
        gameStyle = null;
        previewedStyle = null;
        return;
      }
      gameStyle ??= { blend: { ...host.style.base.blend } } as StyleSpec;
      previewedStyle = preset;
      setStyle(preset as StyleSpec);
    },
    current: () => ({ quality: previewedQuality, style: previewedStyle }),
    restore() {
      previews.quality(null);
      previews.style(null);
    },
  };
  return previews;
}
