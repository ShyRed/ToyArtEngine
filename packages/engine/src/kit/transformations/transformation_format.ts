/**
 * The `worldTransformation` Data Document (M16 contract §15.1): timed stages of style, music, SFX,
 * particles, Signals and Component patches, and the world Flag that records it. File
 * `content/transformations/<name>.transformation.json`, Asset ID `transformation.<name>`. Validated
 * on import and on load (TAE9040).
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field, STABLE_ID_PATTERN, type ValidationProblem } from "@toyart/core";
import {
  checkFlagName,
  checkKeys,
  checkList,
  checkNumber,
  checkPattern,
  checkRecord,
  DOCUMENT_ENTRY_ID_PATTERN,
  join,
  type JsonRecord,
} from "../dialogue/document_checks.ts";
import { kitErrors } from "../kit_errors.ts";
import { transformationJsonSchema } from "./transformation_json_schema.ts";

/** One stage of a World Transformation Event; every field but `id` and `atS` is optional. */
export interface WorldTransformationStage {
  readonly id: string;
  /** Seconds from the start; non-decreasing over the stages. */
  readonly atS: number;
  /** A Style blend through `style.transition` over `durationS`. */
  readonly style?: Readonly<Record<string, unknown>> & { readonly durationS?: number };
  /** Music changes through `game.audio.music`. */
  readonly music?: {
    readonly intensity?: number;
    readonly section?: string;
    readonly layers?: Readonly<Record<string, boolean | null>>;
  };
  /** A 2D Sound Reference. */
  readonly sfx?: string;
  /** At most 8 particle bursts. */
  readonly particles?: readonly {
    readonly preset: string;
    readonly position: readonly [number, number, number];
    readonly count?: number;
  }[];
  /** Signals to set. */
  readonly signals?: Readonly<Record<string, boolean>>;
  /** At most 32 patches of non-networked Level Entities by Stable ID. */
  readonly patches?: readonly {
    readonly entity: string;
    readonly component: string;
    readonly data?: Readonly<Record<string, unknown>>;
    readonly remove?: boolean;
  }[];
}

/** A worldTransformation document. */
export interface WorldTransformationDocument {
  readonly type: "worldTransformation";
  readonly formatVersion: 1;
  readonly id: string;
  /** The world Flag that records that the transformation happened. */
  readonly flag: string;
  /** At most 16 stages. */
  readonly stages: readonly WorldTransformationStage[];
}

/** The format's limits (§15.1). */
export const WORLD_TRANSFORMATION_LIMITS: Readonly<{
  stages: 16;
  particles: 8;
  patches: 32;
}> = Object.freeze({ stages: 16, particles: 8, patches: 32 });

const DOCUMENT_KEYS = ["$schema", "type", "formatVersion", "id", "formerIds", "flag", "stages"];
const STAGE_KEYS = ["id", "atS", "style", "music", "sfx", "particles", "signals", "patches"];
const MUSIC_KEYS = ["intensity", "section", "layers"];
const PARTICLE_KEYS = ["preset", "position", "count"];
const PATCH_KEYS = ["entity", "component", "data", "remove"];
const NAME_PATTERN = /^[a-z][A-Za-z0-9]*$/;
const SOUND_PATTERN = /^(audio|sfx|feel)\.[A-Za-z0-9][A-Za-z0-9-]*$/;
/** Longest stage time (s). */
const MAX_AT_S = 3600;

/** The length of a transformation (s): the last stage's `atS` plus its `style.durationS`. */
export function transformationLengthS(document: WorldTransformationDocument): number {
  const last = document.stages[document.stages.length - 1];
  if (last === undefined) return 0;
  return last.atS + (last.style?.durationS ?? 0);
}

/** Every structural problem of a worldTransformation document; never throws. */
export function transformationProblems(document: unknown): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!checkRecord(document, "", problems)) return problems;
  checkKeys(document, DOCUMENT_KEYS, "", problems);
  checkFlagName(document.flag, "flag", problems);
  const stages = document.stages;
  if (!checkList(stages, "stages", problems, WORLD_TRANSFORMATION_LIMITS.stages, 1)) {
    return problems;
  }
  const ids = new Set<string>();
  let previousAtS = 0;
  stages.forEach((stage, index) => {
    const path = join("stages", index);
    if (!checkRecord(stage, path, problems)) return;
    checkKeys(stage, STAGE_KEYS, path, problems);
    const id = stage.id;
    if (checkPattern(id, join(path, "id"), problems, DOCUMENT_ENTRY_ID_PATTERN, "a stage id")) {
      if (ids.has(id)) {
        problems.push({ path: join(path, "id"), message: `duplicate stage "${id}"` });
      }
      ids.add(id);
    }
    if (checkNumber(stage.atS, join(path, "atS"), problems, 0, MAX_AT_S)) {
      if (stage.atS < previousAtS) {
        problems.push({
          path: join(path, "atS"),
          message: "atS must not decrease over the stages",
        });
      }
      previousAtS = stage.atS;
    }
    checkStage(stage, path, problems);
  });
  return problems;
}

/** Throws TAE9040 (with the first problem's path) for an invalid document; returns it typed. */
export function assertValidTransformation(
  document: unknown,
  transformation: string,
): WorldTransformationDocument {
  const problems = transformationProblems(document);
  if (problems.length > 0) {
    const first = problems[0];
    throw kitErrors.invalidTransformation({
      transformation,
      path: first.path === "" ? "(root)" : first.path,
      problem: first.message,
    });
  }
  return document as WorldTransformationDocument;
}

/**
 * The `worldTransformation` Data Document format (v1). `flag` is a core Field; the stages are
 * checked by {@link transformationProblems}; `jsonSchema` is {@link transformationJsonSchema}.
 */
export const worldTransformationFormat: DocumentFormat<WorldTransformationDocument> =
  defineDocumentFormat<WorldTransformationDocument>({
    type: "worldTransformation",
    formatVersion: 1,
    doc:
      "A World Transformation Event: timed stages of style, music, SFX, particles, Signals and patches, and its world Flag.",
    assetType: "worldTransformation",
    fileSuffix: ".transformation.json",
    fields: {
      flag: field.string({
        maxLength: 64,
        doc: "The world Flag that records that the transformation happened.",
      }),
    },
    migrations: [],
    jsonSchema: () => transformationJsonSchema(),
    validate(body, _ctx, problems) {
      for (const problem of transformationProblems(body)) problems.push(problem);
    },
  });

/** Checks a stage's optional effect fields. */
function checkStage(stage: JsonRecord, path: string, problems: ValidationProblem[]): void {
  if (stage.style !== undefined && checkRecord(stage.style, join(path, "style"), problems)) {
    const durationS = stage.style.durationS;
    if (durationS !== undefined) {
      checkNumber(durationS, join(path, "style.durationS"), problems, 0, MAX_AT_S);
    }
  }
  if (stage.music !== undefined && checkRecord(stage.music, join(path, "music"), problems)) {
    const music = stage.music;
    const at = join(path, "music");
    checkKeys(music, MUSIC_KEYS, at, problems);
    if (music.intensity !== undefined) {
      checkNumber(music.intensity, join(at, "intensity"), problems, 0, 1);
    }
    if (music.section !== undefined) {
      checkPattern(
        music.section,
        join(at, "section"),
        problems,
        NAME_PATTERN,
        "a Music Section name",
        32,
      );
    }
    if (music.layers !== undefined && checkRecord(music.layers, join(at, "layers"), problems)) {
      for (const [name, on] of Object.entries(music.layers)) {
        if (!NAME_PATTERN.test(name)) {
          problems.push({ path: join(join(at, "layers"), name), message: "expected a layer name" });
        }
        if (on !== null && typeof on !== "boolean") {
          problems.push({
            path: join(join(at, "layers"), name),
            message: "expected true, false or null",
          });
        }
      }
    }
  }
  if (stage.sfx !== undefined) {
    checkPattern(stage.sfx, join(path, "sfx"), problems, SOUND_PATTERN, "a Sound Reference");
  }
  checkParticles(stage.particles, join(path, "particles"), problems);
  if (stage.signals !== undefined && checkRecord(stage.signals, join(path, "signals"), problems)) {
    for (const [name, on] of Object.entries(stage.signals)) {
      const at = join(join(path, "signals"), name);
      checkFlagName(name, at, problems);
      if (typeof on !== "boolean") problems.push({ path: at, message: "expected true or false" });
    }
  }
  checkPatches(stage.patches, join(path, "patches"), problems);
}

function checkParticles(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (value === undefined) return;
  if (!checkList(value, path, problems, WORLD_TRANSFORMATION_LIMITS.particles)) return;
  value.forEach((burst, index) => {
    const at = join(path, index);
    if (!checkRecord(burst, at, problems)) return;
    checkKeys(burst, PARTICLE_KEYS, at, problems);
    checkPattern(
      burst.preset,
      join(at, "preset"),
      problems,
      NAME_PATTERN,
      "a particle preset name",
      32,
    );
    const position = burst.position;
    if (
      !Array.isArray(position) || position.length !== 3 ||
      !position.every((n) => typeof n === "number" && Number.isFinite(n))
    ) {
      problems.push({ path: join(at, "position"), message: "expected [x, y, z]" });
    }
    if (burst.count !== undefined) {
      checkNumber(burst.count, join(at, "count"), problems, 1, 1024, true);
    }
  });
}

function checkPatches(value: unknown, path: string, problems: ValidationProblem[]): void {
  if (value === undefined) return;
  if (!checkList(value, path, problems, WORLD_TRANSFORMATION_LIMITS.patches)) return;
  value.forEach((patch, index) => {
    const at = join(path, index);
    if (!checkRecord(patch, at, problems)) return;
    checkKeys(patch, PATCH_KEYS, at, problems);
    checkPattern(patch.entity, join(at, "entity"), problems, STABLE_ID_PATTERN, "a Stable ID", 512);
    checkPattern(
      patch.component,
      join(at, "component"),
      problems,
      NAME_PATTERN,
      "a Component name",
      64,
    );
    const removes = patch.remove === true;
    if (patch.remove !== undefined && typeof patch.remove !== "boolean") {
      problems.push({ path: join(at, "remove"), message: "expected true or false" });
    }
    if (patch.data !== undefined) checkRecord(patch.data, join(at, "data"), problems);
    if (removes === (patch.data !== undefined)) {
      problems.push({ path: at, message: "a patch has either data or remove: true" });
    }
  });
}
