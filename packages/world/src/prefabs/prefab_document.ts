/**
 * The Prefab document (`prefab` v1, WLD-03, M04 §7.1): a root with children, Prefab Variants
 * (`base`), nested instances (`$prefab`) and renamed child paths.
 *
 * @module
 */

import type { DocumentEnvelope } from "@toyart/assets";
import type { EntityDocument } from "../entities/entity_document.ts";

/** A Prefab document. */
export interface PrefabDocument extends DocumentEnvelope {
  readonly type: "prefab";
  readonly formatVersion: 1;
  /** "prefab.<name>". */
  readonly id: string;
  readonly doc?: string;
  /** Makes this Prefab a Prefab Variant of another Prefab. */
  readonly base?: string;
  /** Required and complete (rule R5). */
  readonly componentVersions: Readonly<Record<string, number>>;
  /**
   * Child paths renamed since earlier versions of this Prefab: old path -> new path ("lid" -> "cover").
   * Applied to `$overrides` keys of instances and to saved Stable IDs ("crate-1/lid") during
   * resolution, so a rename never breaks a Level or a Save.
   */
  readonly renamed?: Readonly<Record<string, string>>;
  /** Entry ids removed from this Prefab; no entry may use them again (TAE7201). */
  readonly retiredIds?: readonly string[];
  /**
   * Non-variants: entries[0] is the root with "id": "root" and no parent (it may itself be an
   * instance, `$prefab`); other entries reach the root through parent. Variants: patch entries
   * (matched by id, no parent) and `$add` entries (new ids, with parent).
   */
  readonly entities: readonly EntityDocument[];
}
