/**
 * The Level 1 -> 2 migration (M04 §6.2): Level-wide values move into `settings`; ids for the Level
 * and every Entity; `chunk` and a complete `componentVersions` (1 for every Component present, the
 * one place where "absent means version 1" applies).
 *
 * @module
 */

import { ENTRY_ID_PATTERN } from "@toyart/core";
import type { DocumentMigration } from "@toyart/assets";

/** Longest entry id. */
const MAX_ID_LENGTH = 40;

/**
 * `kebab(text)` of §6.2: split camelCase boundaries, fold to ASCII (NFKD, drop non-ASCII), lower-case,
 * replace every run of [^a-z0-9]+ with "-", trim "-", cut to 40 characters, trim a trailing "-".
 */
export function kebabId(text: string): string {
  const folded = text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").normalize("NFKD")
    // deno-lint-ignore no-control-regex
    .replace(/[^\x00-\x7f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return folded.slice(0, MAX_ID_LENGTH).replace(/-+$/, "");
}

/** The candidate id of entity `index` (§6.2 step 4). */
function candidateId(entity: Record<string, unknown>, index: number): string {
  const name = entity.name as { value?: unknown } | undefined;
  const candidate = typeof name?.value === "string" ? kebabId(name.value) : "";
  return candidate === "" || candidate === "root" || !ENTRY_ID_PATTERN.test(candidate)
    ? `entity-${index + 1}`
    : candidate;
}

/**
 * `base` when no earlier entity was assigned it, else `base` with the first free suffix "-2",
 * "-3", ... (cut so the result stays <= 40 characters) that is neither assigned nor any other
 * entity's pending candidate.
 */
function withFreeSuffix(
  base: string,
  assigned: (id: string) => boolean,
  taken: (id: string) => boolean,
): string {
  if (!assigned(base)) return base;
  for (let n = 2;; n++) {
    const suffix = `-${n}`;
    const id = base.slice(0, MAX_ID_LENGTH - suffix.length).replace(/-+$/, "") + suffix;
    if (!taken(id)) return id;
  }
}

/** Level-wide values move into settings; ids for the Level and every Entity. */
export const levelV1ToV2: DocumentMigration = {
  from: 1,
  doc: "Level-wide values move into settings; ids for the Level and every Entity",
  moves: {
    perspective: "settings.perspective",
    style: "settings.style",
    styleTransition: "settings.styleTransition",
  },
  migrate(body: Record<string, unknown>): Record<string, unknown> {
    const { perspective, style, styleTransition, entities, ...rest } = body;
    const list = Array.isArray(entities) ? entities as Record<string, unknown>[] : [];
    const settings: Record<string, unknown> = {};
    if (perspective !== undefined) settings.perspective = perspective;
    if (style !== undefined) settings.style = style;
    if (styleTransition !== undefined) settings.styleTransition = styleTransition;

    const candidates = list.map(candidateId);
    const assigned = new Set<string>();
    const ids = candidates.map((candidate, index) => {
      const taken = (id: string) =>
        assigned.has(id) || candidates.some((other, j) => j !== index && other === id);
      const id = withFreeSuffix(candidate, (id) => assigned.has(id), taken);
      assigned.add(id);
      return id;
    });

    const used = new Set<string>();
    for (const entity of list) for (const key of Object.keys(entity)) used.add(key);
    const componentVersions: Record<string, number> = {};
    for (const key of [...used].sort()) componentVersions[key] = 1;

    const name = typeof rest.name === "string" ? rest.name : "";
    return {
      ...rest,
      id: `level.${kebabId(name)}`,
      ...(Object.keys(settings).length === 0 ? {} : { settings }),
      chunk: { x: 0, z: 0 },
      componentVersions,
      entities: list.map((entity, index) => ({ id: ids[index], ...entity })),
    };
  },
};
