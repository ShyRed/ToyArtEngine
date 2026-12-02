/**
 * The `level` format (v3, WLD-01, M04 §6.1, M08 §13.1) and its migration list.
 *
 * `fields` holds the body keys core Fields can express. `settings` (a Style spec is a union) and
 * `entities` (Component keys come from the registry) are checked by `validate`, which also reports
 * unknown top-level keys, retired ids, `settings.recipe` (TAE7312) and the entity count limit.
 *
 * @module
 */

import { DEFAULT_DOCUMENT_LIMITS, defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field, PERSPECTIVES, type ValidationProblem } from "@toyart/core";
import { isRecord } from "../entities/document_data.ts";
import { validateEntityEntries } from "../entities/validate_entries.ts";
import { documentEntryDependencies } from "./level_dependencies.ts";
import { LEVEL_CAMERA_RIGS, type LevelDocument } from "./level_document.ts";
import { levelV1ToV2 } from "./level_v1_to_v2.ts";
import { levelV2ToV3 } from "./level_v2_to_v3.ts";

/** Body keys outside `fields`, checked by `validate`. */
const VALIDATED_KEYS = new Set(["settings", "entities"]);

/** camelCase names (Level and Level Script names). */
const CAMEL_CASE = /^[a-z][a-zA-Z0-9]*$/;

/** The `level` format (v3). */
export const levelFormat: DocumentFormat<LevelDocument> = defineDocumentFormat<LevelDocument>({
  type: "level",
  formatVersion: 3,
  doc:
    "A Level: settings, Chunk Key, Level Script and the entity entries it spawns (Chunk Content).",
  assetType: "level",
  fileSuffix: ".level.json",
  fields: {
    name: field.string({
      maxLength: 64,
      doc: "camelCase; what LevelControl.current, recordings and logs show.",
    }),
    doc: field.optional(
      field.string({ maxLength: 1000, doc: "One or two sentences about the Level." }),
    ),
    chunk: field.optional(
      field.object({ x: field.integer(), z: field.integer() }, {
        doc: "The Level's Chunk Key; default { x: 0, z: 0 }.",
      }),
    ),
    script: field.optional(
      field.string({
        maxLength: 64,
        doc: "Name of a registered Level Script, run after spawning.",
      }),
    ),
    componentVersions: field.record(field.integer({ default: 1, min: 1 }), {
      doc: "Every Component key used in `entities` (patches included) -> its version (rule R5).",
    }),
    retiredIds: field.optional(
      field.list(field.string({ maxLength: 40 }), {
        maxLength: 20_000,
        doc: "Entry ids removed from this Level; never reused. Sorted, unique.",
      }),
    ),
  },
  migrations: [levelV1ToV2, levelV2ToV3],
  validate(body, ctx, problems) {
    const record = body as unknown as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (["$schema", "type", "formatVersion", "id", "formerIds"].includes(key)) continue;
      if (Object.hasOwn(levelFormat.fields, key) || VALIDATED_KEYS.has(key)) continue;
      problems.push({ path: key, message: `TAE7201: unknown key "${key}"` });
    }
    if (typeof record.name === "string" && !CAMEL_CASE.test(record.name)) {
      problems.push({
        path: "name",
        message: `TAE7201: Level name "${record.name}" must be camelCase`,
      });
    }
    if (typeof record.script === "string" && !CAMEL_CASE.test(record.script)) {
      problems.push({ path: "script", message: "TAE7303: Level Script names are camelCase" });
    }
    checkSettings(record.settings, problems);
    const retiredIds = Array.isArray(record.retiredIds) ? record.retiredIds as string[] : [];
    checkRetiredIds(retiredIds, problems);
    const entities = record.entities;
    const limit = DEFAULT_DOCUMENT_LIMITS.maxEntitiesPerDocument;
    if (Array.isArray(entities) && entities.length > limit) {
      problems.push({
        path: "entities",
        message:
          `TAE7210: limit \`maxEntitiesPerDocument\` (${limit}) exceeded: ${entities.length} entries`,
      });
      return;
    }
    validateEntityEntries(entities, record.componentVersions, problems, {
      kind: "level",
      registry: ctx.registry,
      retiredIds,
    });
  },
  dependencies(body) {
    return [...new Set(documentEntryDependencies(body.entities))].sort();
  },
});

/**
 * `settings`: Perspective, style, styleTransition, the reserved `recipe`, and (v3) bounds,
 * killPlaneY, cameraRig, music and spawnPoint.
 */
function checkSettings(settings: unknown, problems: ValidationProblem[]): void {
  if (settings === undefined) return;
  if (!isRecord(settings)) {
    problems.push({ path: "settings", message: "TAE7201: `settings` must be an object" });
    return;
  }
  for (const key of Object.keys(settings)) {
    const value = settings[key];
    const path = `settings.${key}`;
    switch (key) {
      case "perspective":
        if (!(PERSPECTIVES as readonly unknown[]).includes(value)) {
          problems.push({
            path,
            message: `TAE7201: perspective must be one of ${PERSPECTIVES.join(", ")}`,
          });
        }
        break;
      case "style":
        if (typeof value !== "string" && !isRecord(value)) {
          problems.push({
            path,
            message: "TAE7201: style is a Style Preset id, a full preset or { blend, overrides }",
          });
        }
        break;
      case "styleTransition":
        checkStyleTransition(value, path, problems);
        break;
      case "recipe":
        // TAE7304 is retired (M12): Level format v4 validates the setting itself (§5.1). Until
        // the v4 format lands, a non-null recipe is still refused, now as TAE7312.
        if (value !== null) {
          problems.push({
            path,
            message: "TAE7312: `settings.recipe` needs Level format v4 (M12); set it to null",
          });
        }
        break;
      case "bounds":
        checkBounds(value, path, problems);
        break;
      case "killPlaneY":
        if (typeof value !== "number" || !Number.isFinite(value)) {
          problems.push({ path, message: "TAE7201: killPlaneY must be a finite number" });
        }
        break;
      case "cameraRig":
        if (!(LEVEL_CAMERA_RIGS as readonly unknown[]).includes(value)) {
          problems.push({
            path,
            message: `TAE7201: cameraRig must be one of ${LEVEL_CAMERA_RIGS.join(", ")}`,
          });
        }
        break;
      case "music":
        if (value !== null && (typeof value !== "string" || value.length > 96)) {
          problems.push({ path, message: "TAE7201: music is an Asset ID or null" });
        }
        break;
      case "spawnPoint":
        if (typeof value !== "string" || value === "" || value.length > 64) {
          problems.push({ path, message: "TAE7201: spawnPoint is a spawn point name" });
        }
        break;
      default:
        problems.push({ path, message: `TAE7201: unknown key "${key}"` });
    }
  }
}

/** `{ durationS?: number >= 0, ease?: string }`. */
function checkStyleTransition(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (!isRecord(value)) {
    problems.push({ path, message: "TAE7201: styleTransition must be { durationS?, ease? }" });
    return;
  }
  for (const key of Object.keys(value)) {
    const item = value[key];
    if (key === "durationS") {
      if (typeof item !== "number" || !(item >= 0)) {
        problems.push({ path: `${path}.durationS`, message: "TAE7201: durationS must be >= 0" });
      }
    } else if (key === "ease") {
      if (typeof item !== "string") {
        problems.push({ path: `${path}.ease`, message: "TAE7201: ease must be an easing name" });
      }
    } else {
      problems.push({ path: `${path}.${key}`, message: `TAE7201: unknown key "${key}"` });
    }
  }
}

/** `{ min: Vec3, max: Vec3 }` with finite numbers and min <= max per axis. */
function checkBounds(value: unknown, path: string, problems: ValidationProblem[]): void {
  const isVec3 = (vector: unknown): vector is Record<"x" | "y" | "z", number> =>
    isRecord(vector) && Object.keys(vector).length === 3 &&
    ["x", "y", "z"].every((axis) => Number.isFinite(vector[axis]));
  if (
    !isRecord(value) || Object.keys(value).length !== 2 || !isVec3(value.min) || !isVec3(value.max)
  ) {
    problems.push({ path, message: "TAE7201: bounds must be { min: {x,y,z}, max: {x,y,z} }" });
    return;
  }
  const { min, max } = value;
  if (min.x > max.x || min.y > max.y || min.z > max.z) {
    problems.push({ path, message: "TAE7201: bounds.min must not exceed bounds.max" });
  }
}

/** `retiredIds` is sorted and unique. */
function checkRetiredIds(ids: readonly string[], problems: ValidationProblem[]): void {
  for (let i = 1; i < ids.length; i++) {
    if (!(ids[i - 1] < ids[i])) {
      problems.push({
        path: `retiredIds[${i}]`,
        message: "TAE7201: retiredIds must be sorted and unique",
      });
      return;
    }
  }
}
