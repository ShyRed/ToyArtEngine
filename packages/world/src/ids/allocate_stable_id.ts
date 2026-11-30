/**
 * Stable ID allocation for the editor (M08 §5.1): new entries get a readable, unused id such as
 * "toy-crate-3".
 *
 * @module
 */

import { ENTRY_ID_PATTERN, type World } from "@toyart/core";
import { kebabId } from "../level/level_v1_to_v2.ts";

/** Longest entry id (ENTRY_ID_PATTERN). */
const MAX_ID_LENGTH = 40;

/** Base used when `base` has no usable characters. */
const FALLBACK_BASE = "entity";

/**
 * A new Stable ID `<base>-<n>` (smallest n ≥ 1) not used by a live Entity nor listed in
 * `reserved` (the working document's ids and retiredIds). `base` is kebab-cased and cut to fit
 * ENTRY_ID_PATTERN.
 */
export function allocateStableId(
  world: World,
  base: string,
  reserved: ReadonlySet<string> = new Set(),
): string {
  const kebab = kebabId(base);
  const stem = kebab === "" ? FALLBACK_BASE : kebab;
  const used = liveEntryIds(world);
  for (let n = 1;; n++) {
    const suffix = `-${n}`;
    const head = stem.slice(0, MAX_ID_LENGTH - suffix.length).replace(/-+$/, "");
    const id = `${
      head === "" ? FALLBACK_BASE.slice(0, MAX_ID_LENGTH - suffix.length) : head
    }${suffix}`;
    if (!used.has(id) && !reserved.has(id) && ENTRY_ID_PATTERN.test(id)) return id;
  }
}

/** The first segment of every live Stable ID (an instance's children share their root's). */
function liveEntryIds(world: World): Set<string> {
  const ids = new Set<string>();
  for (const entity of world.entities) {
    const uid = entity.uid?.value;
    if (typeof uid === "string" && uid !== "") ids.add(uid.split("/")[0]);
  }
  return ids;
}
