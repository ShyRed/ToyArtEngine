/**
 * The `style` Resource: the resolved Style Preset every package reads.
 *
 * @module
 */

import { deepFreeze } from "./deep_freeze.ts";
import { resolveStyle } from "./resolve_style.ts";
import type { StyleOverride, StylePreset, StylePresetId } from "./style_preset.ts";

/** Resource "style". */
export interface StyleState {
  /** The resolved Style Preset every package reads. Never mutate it. */
  readonly preset: Readonly<StylePreset>;
  /** Incremented on every change; consumers compare it once per Frame. */
  readonly version: number;
  /** Replace the active style (validated); bumps `version`. */
  set(base: StylePresetId | StylePreset, overrides?: readonly StyleOverride[]): void;
}

declare module "@toyart/core" {
  interface ResourceTypes {
    style: StyleState;
  }
}

/**
 * A new `StyleState` holding `preset`, which must already be resolved and valid. The preset is
 * deeply frozen. `version` starts at 1, so a consumer that starts from 0 refreshes on its first
 * Frame. A failed `set` throws and leaves both `preset` and `version` unchanged.
 */
export function createStyleState(preset: StylePreset): StyleState {
  let current: Readonly<StylePreset> = deepFreeze(preset);
  let version = 1;
  return {
    get preset() {
      return current;
    },
    get version() {
      return version;
    },
    set(base, overrides) {
      current = deepFreeze(resolveStyle(base, overrides));
      version++;
    },
  };
}
