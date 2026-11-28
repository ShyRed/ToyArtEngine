/**
 * Stable IDs (CORE-12, M04 §4.3): the text rules for Entity Stable IDs and document entry ids, and
 * the `stableIds` Resource type (the index of live Entities with a `uid`).
 *
 * The index itself is maintained by query hooks on `uid` (add, replace, remove, despawn).
 *
 * @module
 */

import { coreErrors } from "../errors/core_errors.ts";
import type { ToyArtError } from "../errors/toyart_error.ts";
import { getLogger } from "../log/logger.ts";
import type { Entity, EntityId } from "./entity.ts";
import type { World } from "./world.ts";

/** One Stable ID segment as a regular expression source (an entry id, a Prefab child path step). */
export const STABLE_ID_SEGMENT = "[a-z0-9][a-z0-9-]{0,39}";

/** Longest runtime Stable ID, in UTF-16 code units. */
export const MAX_STABLE_ID_LENGTH = 512;

/**
 * A runtime Stable ID: segments of [a-z0-9][a-z0-9-]{0,39} joined by "/", total <= 512 (checked by
 * {@link isStableId}). "root" is not a valid first segment. The first segment is the authored entry
 * id; later segments are Prefab child paths. ":" is reserved for a later document scope prefix
 * ("<scope>:<id>", M10/M13) and rejected in M04.
 */
export const STABLE_ID_PATTERN: RegExp =
  /^(?!root(\/|$))[a-z0-9][a-z0-9-]{0,39}(\/[a-z0-9][a-z0-9-]{0,39})*$/;

/**
 * An authored entry id in a Level or Prefab document: exactly one segment. "root" is valid only as
 * a Prefab's entries[0] id (checked by the document formats, TAE7201). "constructor" and "prototype"
 * are excluded: child paths become `$overrides` and `renamed` keys, where those keys are banned
 * (TAE7208, M04 D16).
 */
export const ENTRY_ID_PATTERN: RegExp = /^(?!(?:constructor|prototype)$)[a-z0-9][a-z0-9-]{0,39}$/;

/** "~" followed by a positive integer: a local reference inside one machine-written document. */
const LOCAL_REF_PATTERN = /^~[1-9][0-9]*$/;

/** True when `text` is a valid runtime Stable ID (pattern and length). */
export function isStableId(text: string): boolean {
  return typeof text === "string" && text.length <= MAX_STABLE_ID_LENGTH &&
    STABLE_ID_PATTERN.test(text);
}

/** "~" followed by a positive integer: a local reference inside one machine-written document. */
export function isLocalRef(text: string): boolean {
  return typeof text === "string" && LOCAL_REF_PATTERN.test(text);
}

/** Resource "stableIds": the index of live Entities with a `uid`. */
export interface StableIds {
  /** Live Entity with this Stable ID, or undefined. O(1), allocation-free. */
  get(uid: string): EntityId | undefined;
  /** The Stable ID of a live Entity, or undefined. */
  uidOf(entity: EntityId): string | undefined;
  /** Number of indexed Entities. */
  readonly size: number;
}

/**
 * Internal: the `stableIds` Resource value of one World, maintained by query hooks on `uid`.
 *
 * Adding a `uid` whose value is live on another Entity is TAE1009 and a malformed value TAE1010:
 * thrown outside phases, logged at the phase-end flush inside phases (the Entity keeps the
 * Component but is not indexed). Replacing `uid` data in place (`world.add` on an Entity that
 * already has it) runs no query hook in core (M01 §3.4 flush rule 5), so every hit is checked
 * against the live value: a stale entry reads as undefined, and `uidOf` reads the live Component.
 */
export function createStableIds(world: World): StableIds {
  return new StableIdIndex(world);
}

const log = getLogger("core");

/** The index behind the `stableIds` Resource. */
class StableIdIndex implements StableIds {
  readonly #world: World;
  /** Stable ID -> the Entity that holds it (the first one indexed). */
  readonly #byUid = new Map<string, Entity>();
  /** EntityId -> the Stable ID it was indexed under. */
  readonly #uidByEntity = new Map<EntityId, string>();

  constructor(world: World) {
    this.#world = world;
    const query = world.query({ with: ["uid"] });
    query.onEntityAdded((entity) => this.#index(entity));
    query.onEntityRemoved((entity) => this.#unindex(entity));
  }

  get size(): number {
    return this.#byUid.size;
  }

  get(uid: string): EntityId | undefined {
    const entity = this.#byUid.get(uid);
    if (entity === undefined) return undefined;
    const current = entity.uid as { value?: unknown } | undefined;
    return current !== undefined && current.value === uid ? entity.id : undefined;
  }

  uidOf(entity: EntityId): string | undefined {
    if (!this.#uidByEntity.has(entity)) return undefined;
    const current = this.#world.get(entity)?.uid as { value?: unknown } | undefined;
    return typeof current?.value === "string" ? current.value : undefined;
  }

  #index(entity: Entity): void {
    const value = (entity.uid as { value?: unknown } | undefined)?.value;
    if (typeof value !== "string" || !isStableId(value)) {
      this.#report(coreErrors.invalidStableId({
        value: String(value),
        suggestion: suggestStableId(String(value)),
      }));
      return;
    }
    const holder = this.#byUid.get(value);
    if (holder !== undefined && holder !== entity && this.get(value) === undefined) {
      this.#unindex(holder); // a stale entry: its uid was replaced in place
    } else if (holder !== undefined && holder !== entity) {
      this.#report(coreErrors.duplicateStableId({ uid: value, entities: [holder.id, entity.id] }));
      return;
    }
    this.#byUid.set(value, entity);
    this.#uidByEntity.set(entity.id, value);
  }

  #unindex(entity: Entity): void {
    const value = this.#uidByEntity.get(entity.id);
    if (value === undefined) return;
    this.#uidByEntity.delete(entity.id);
    if (this.#byUid.get(value) === entity) this.#byUid.delete(value);
  }

  /** Throw outside phases; log inside them (the phase-end flush must finish). */
  #report(error: ToyArtError): void {
    if (this.#world.phase === null) throw error;
    log.error(error);
  }
}

/** A lower-case kebab rewrite of a malformed Stable ID for the TAE1010 fix, or "". */
function suggestStableId(value: string): string {
  const segments = value.toLowerCase().split("/").map((segment) =>
    segment.replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40)
  ).filter((segment) => segment !== "");
  if (segments.length > 0 && segments[0] === "root") segments[0] = "root-1";
  const suggestion = segments.join("/");
  return isStableId(suggestion) && suggestion !== value ? suggestion : "";
}
