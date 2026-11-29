/**
 * The Level document (`level` v2, WLD-01, M04 §6.1): settings, Chunk Key, Level Script, complete
 * componentVersions and the entity entries (Chunk Content, absolute World Positions).
 *
 * @module
 */

import type { DocumentEnvelope } from "@toyart/assets";
import type { Perspective } from "@toyart/core";
import type { StyleSpec, StyleTransitionOptions } from "@toyart/style";
import type { ChunkKey } from "../chunks/chunk_key.ts";
import type { EntityDocument } from "../entities/entity_document.ts";

/** Level-wide values, applied before the Level's Entities spawn. */
export interface LevelSettings {
  /** Applied before Entities spawn; absent = keep the Game's current Perspective (M02 rule). */
  readonly perspective?: Perspective;
  /** M03 §12.3, applied after the Perspective; JSON form of StyleSpec (preset id, full preset, or { blend, overrides }). */
  readonly style?: StyleSpec;
  readonly styleTransition?: StyleTransitionOptions;
  /** Recipe Asset ID; reserved until M11: must be absent or null (TAE7304). */
  readonly recipe?: string | null;
}

/** A Level document. */
export interface LevelDocument extends DocumentEnvelope {
  readonly type: "level";
  readonly formatVersion: 2;
  /** "level.<name>". */
  readonly id: string;
  /** camelCase; what LevelControl.current, recordings and logs show. */
  readonly name: string;
  readonly doc?: string;
  readonly settings?: LevelSettings;
  /** The Level's Chunk Key (§8); default { x: 0, z: 0 }. */
  readonly chunk?: ChunkKey;
  /** Name of a registered Level Script, run after spawning (like LevelDefinition.setup). */
  readonly script?: string;
  /** Required and complete: every Component key used in `entities` (patches included) -> its version (rule R5). */
  readonly componentVersions: Readonly<Record<string, number>>;
  /** Entry ids removed from this Level; no entry may use them again (TAE7201). Sorted, unique. */
  readonly retiredIds?: readonly string[];
  /** Chunk Content: every entry has an "id"; `transform.position` values are absolute World Positions (§8). */
  readonly entities: readonly EntityDocument[];
}
