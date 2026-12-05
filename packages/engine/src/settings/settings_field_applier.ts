/**
 * One settings field as the applier (`apply_settings.ts`) handles it: how to read it from a
 * document, apply it to the Game, and correct the store when applying fails. Internal.
 *
 * @module
 */

import type { SettingsDocument } from "./settings_format.ts";
import type { SettingsPatch } from "./settings_store.ts";

/** One settings field: how to read it, apply it and correct it to its default. */
export interface FieldApplier {
  /** The field's name in TAE9020 warnings ("accessibility.cameraShake"). */
  readonly field: string;
  /** The value compared between documents: the field is applied when it changed. */
  read(document: Readonly<SettingsDocument>): unknown;
  /** Throws (any error) when the value cannot be applied; may return a correction. */
  apply(value: unknown, initial: boolean): SettingsPatch | void;
  /** The store correction after a failure. */
  readonly reset: SettingsPatch;
}
