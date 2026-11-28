/**
 * The `prefab` format (v1, WLD-03, M04 §7.1).
 *
 * `fields` holds the body keys core Fields can express; `entities` (Component keys come from the
 * registry) is checked by `validate`: entry rules, a root `entities[0]` (non-variants), parent
 * chains, `$add` and patch entries (variants), and, with the Game's registry, every Component value
 * after its layer's migrations.
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field, isStableId, type ValidationProblem } from "@toyart/core";
import { isRecord } from "../entities/document_data.ts";
import { validateEntityEntries } from "../entities/validate_entries.ts";
import { documentEntryDependencies } from "../level/level_dependencies.ts";
import type { PrefabDocument } from "./prefab_document.ts";

/** Body keys outside `fields`, checked by `validate`. */
const VALIDATED_KEYS = new Set(["entities"]);

/** The `prefab` format (v1). */
export const prefabFormat: DocumentFormat<PrefabDocument> = defineDocumentFormat<PrefabDocument>({
  type: "prefab",
  formatVersion: 1,
  doc:
    "A Prefab: a root entity with children, optionally a Prefab Variant of a base Prefab, with nested instances.",
  assetType: "prefab",
  fileSuffix: ".prefab.json",
  fields: {
    doc: field.optional(
      field.string({ maxLength: 1000, doc: "One or two sentences about the Prefab." }),
    ),
    base: field.optional(
      field.assetId("prefab", { doc: "Makes this Prefab a Prefab Variant of the base Prefab." }),
    ),
    componentVersions: field.record(field.integer({ default: 1, min: 1 }), {
      doc: "Every Component key used in `entities` (patches included) -> its version (rule R5).",
    }),
    renamed: field.optional(
      field.record(field.string({ maxLength: 512 }), {
        doc: 'Child paths renamed since earlier versions: old path -> new path ("lid" -> "cover").',
      }),
    ),
    retiredIds: field.optional(
      field.list(field.string({ maxLength: 40 }), {
        maxLength: 20_000,
        doc: "Entry ids removed from this Prefab; never reused.",
      }),
    ),
  },
  migrations: [],
  validate(body, ctx, problems) {
    const record = body as unknown as Record<string, unknown>;
    checkUnknownKeys(record, problems);
    checkRenamed(record.renamed, problems);
    if (record.base === record.id && typeof record.base === "string") {
      problems.push({ path: "base", message: `TAE7403: "${record.base}" is its own base` });
    }
    const variant = typeof record.base === "string" && record.base !== "";
    if (!variant && Array.isArray(record.entities) && record.entities.length === 0) {
      problems.push({
        path: "entities",
        message: 'TAE7405: a Prefab needs a root entry ("id": "root")',
      });
    }
    validateEntityEntries(record.entities, record.componentVersions, problems, {
      kind: variant ? "variant" : "prefab",
      registry: ctx.registry,
      retiredIds: Array.isArray(record.retiredIds) ? record.retiredIds as string[] : [],
    });
  },
  dependencies(body) {
    const deps = documentEntryDependencies(body.entities);
    if (typeof body.base === "string" && body.base !== "") deps.push(body.base);
    return [...new Set(deps)].sort();
  },
});

/** Every top-level key is an envelope key, a `fields` key or `entities`. */
function checkUnknownKeys(
  record: Readonly<Record<string, unknown>>,
  problems: ValidationProblem[],
): void {
  for (const key of Object.keys(record)) {
    if (["$schema", "type", "formatVersion", "id", "formerIds"].includes(key)) continue;
    if (Object.hasOwn(prefabFormat.fields, key) || VALIDATED_KEYS.has(key)) continue;
    problems.push({ path: key, message: `TAE7201: unknown key "${key}"` });
  }
}

/** `renamed` maps child paths to child paths. */
function checkRenamed(renamed: unknown, problems: ValidationProblem[]): void {
  if (!isRecord(renamed)) return;
  for (const from of Object.keys(renamed)) {
    const to = renamed[from];
    if (!isStableId(from) || typeof to !== "string" || !isStableId(to)) {
      problems.push({
        path: `renamed.${from}`,
        message: 'TAE7201: `renamed` maps child paths to child paths ("lid": "cover")',
      });
    }
  }
}
