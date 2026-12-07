/**
 * The `dialogue` Data Document (M16 contract §13.1): nodes with String Table keys, choices,
 * conditions on Flags and effects on Flags. File `content/dialogues/<name>.dialogue.json`, Asset
 * ID `dialogue.<name>`. Validated on import and on load (TAE9039).
 *
 * @module
 */

import { defineDocumentFormat, type DocumentFormat } from "@toyart/assets";
import { field, type ValidationProblem } from "@toyart/core";
import type { FlagScope } from "../flags/flags_resource.ts";
import { kitErrors } from "../kit_errors.ts";
import { dialogueJsonSchema } from "./dialogue_json_schema.ts";
import {
  checkEnum,
  checkFlagName,
  checkKeys,
  checkList,
  checkNumber,
  checkPattern,
  checkRecord,
  DOCUMENT_ENTRY_ID_PATTERN,
  join,
  type JsonRecord,
  STRING_KEY_PATTERN,
} from "./document_checks.ts";

/** A condition on a Flag. */
export interface DialogueCondition {
  readonly flag: string;
  readonly scope?: FlagScope;
  readonly op: "eq" | "ne" | "gte" | "lte";
  readonly value: number;
}

/** An effect on a Flag (`add` saturates at int32). */
export interface DialogueEffect {
  readonly flag: string;
  readonly scope?: FlagScope;
  readonly op: "set" | "add";
  readonly value: number;
}

/** One choice of a node. */
export interface DialogueChoice {
  readonly id: string;
  readonly textKey: string;
  /** The next node, or null to end. */
  readonly next: string | null;
  readonly conditions?: readonly DialogueCondition[];
  readonly effects?: readonly DialogueEffect[];
}

/** One node: a line with either 1–6 choices or a `next`. */
export interface DialogueNode {
  readonly id: string;
  readonly speakerKey?: string;
  readonly textKey: string;
  readonly choices?: readonly DialogueChoice[];
  readonly next?: string | null;
  /** A node whose conditions fail is skipped to its `next`. */
  readonly conditions?: readonly DialogueCondition[];
}

/** A dialogue document. */
export interface DialogueDocument {
  readonly type: "dialogue";
  readonly formatVersion: 1;
  readonly id: string;
  readonly start: string;
  readonly nodes: readonly DialogueNode[];
}

/** The format's limits (§13.1). */
export const DIALOGUE_LIMITS: Readonly<{
  nodes: 64;
  choices: 6;
  conditions: 8;
  effects: 8;
}> = Object.freeze({ nodes: 64, choices: 6, conditions: 8, effects: 8 });

/** Condition operators. */
export const DIALOGUE_CONDITION_OPS: readonly DialogueCondition["op"][] = [
  "eq",
  "ne",
  "gte",
  "lte",
];
/** Effect operators. */
export const DIALOGUE_EFFECT_OPS: readonly DialogueEffect["op"][] = ["set", "add"];

const DOCUMENT_KEYS = ["$schema", "type", "formatVersion", "id", "formerIds", "start", "nodes"];
const NODE_KEYS = ["id", "speakerKey", "textKey", "choices", "next", "conditions"];
const CHOICE_KEYS = ["id", "textKey", "next", "conditions", "effects"];
const FLAG_KEYS = ["flag", "scope", "op", "value"];
const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const KEY = "a String Table key";

/**
 * Every structural problem of a dialogue document: unknown keys, node and choice ids, `start` and
 * `next` references, limits, condition and effect shapes. Never throws.
 */
export function dialogueProblems(document: unknown): ValidationProblem[] {
  const problems: ValidationProblem[] = [];
  if (!checkRecord(document, "", problems)) return problems;
  checkKeys(document, DOCUMENT_KEYS, "", problems);
  const nodes = document.nodes;
  if (!checkList(nodes, "nodes", problems, DIALOGUE_LIMITS.nodes, 1)) return problems;
  const ids = new Set<string>();
  nodes.forEach((node, index) => {
    const id = (node as JsonRecord | null)?.id;
    if (typeof id !== "string") return;
    if (ids.has(id)) {
      problems.push({ path: `nodes[${index}].id`, message: `duplicate node "${id}"` });
    }
    ids.add(id);
  });
  const start = document.start;
  if (checkPattern(start, "start", problems, DOCUMENT_ENTRY_ID_PATTERN, "a node id")) {
    if (!ids.has(start)) problems.push({ path: "start", message: `no node "${start}"` });
  }
  nodes.forEach((node, index) => checkNode(node, `nodes[${index}]`, ids, problems));
  return problems;
}

/**
 * Throws TAE9039 (with the first problem's path) when `document` is not a valid dialogue; returns
 * it typed otherwise. `startDialogue` runs it on every document it loads.
 */
export function assertValidDialogue(document: unknown, dialogue: string): DialogueDocument {
  const problems = dialogueProblems(document);
  if (problems.length > 0) {
    const first = problems[0];
    throw kitErrors.invalidDialogue({
      dialogue,
      path: first.path === "" ? "(root)" : first.path,
      problem: first.message,
    });
  }
  return document as DialogueDocument;
}

/**
 * The `dialogue` Data Document format (v1). `start` is a core Field; everything else (nullable
 * `next`, cross-references, unknown keys) is checked by {@link dialogueProblems}. `jsonSchema` is
 * {@link dialogueJsonSchema} (used by `deno task schemas`).
 */
export const dialogueFormat: DocumentFormat<DialogueDocument> = defineDocumentFormat<
  DialogueDocument
>({
  type: "dialogue",
  formatVersion: 1,
  doc:
    "A dialogue: nodes with String Table keys, choices, conditions on Flags and effects on Flags.",
  assetType: "dialogue",
  fileSuffix: ".dialogue.json",
  fields: {
    start: field.string({ maxLength: 40, doc: "The id of the first node." }),
  },
  migrations: [],
  jsonSchema: () => dialogueJsonSchema(),
  validate(body, _ctx, problems) {
    for (const problem of dialogueProblems(body)) {
      // `start`'s string shape is already reported by the Field check.
      if (problem.path === "start" && problem.message === "expected a node id") continue;
      problems.push(problem);
    }
  },
});

function checkNode(
  node: unknown,
  path: string,
  ids: ReadonlySet<string>,
  problems: ValidationProblem[],
): void {
  if (!checkRecord(node, path, problems)) return;
  checkKeys(node, NODE_KEYS, path, problems);
  checkPattern(node.id, join(path, "id"), problems, DOCUMENT_ENTRY_ID_PATTERN, "a node id");
  checkPattern(node.textKey, join(path, "textKey"), problems, STRING_KEY_PATTERN, KEY);
  if (node.speakerKey !== undefined) {
    checkPattern(node.speakerKey, join(path, "speakerKey"), problems, STRING_KEY_PATTERN, KEY);
  }
  checkFlagList(
    node.conditions,
    join(path, "conditions"),
    problems,
    DIALOGUE_LIMITS.conditions,
    DIALOGUE_CONDITION_OPS,
  );
  if (node.choices === undefined) {
    checkNext(node.next, join(path, "next"), ids, problems);
    return;
  }
  if (node.next !== undefined) {
    problems.push({ path: join(path, "next"), message: "a node has either choices or next" });
  }
  const listPath = join(path, "choices");
  if (!checkList(node.choices, listPath, problems, DIALOGUE_LIMITS.choices, 1)) return;
  const choiceIds = new Set<string>();
  node.choices.forEach((choice, index) => {
    const at = join(listPath, index);
    if (!checkRecord(choice, at, problems)) return;
    checkKeys(choice, CHOICE_KEYS, at, problems);
    const id = choice.id;
    if (checkPattern(id, join(at, "id"), problems, DOCUMENT_ENTRY_ID_PATTERN, "a choice id")) {
      if (choiceIds.has(id)) {
        problems.push({ path: join(at, "id"), message: `duplicate choice "${id}"` });
      }
      choiceIds.add(id);
    }
    checkPattern(choice.textKey, join(at, "textKey"), problems, STRING_KEY_PATTERN, KEY);
    checkNext(choice.next, join(at, "next"), ids, problems);
    checkFlagList(
      choice.conditions,
      join(at, "conditions"),
      problems,
      DIALOGUE_LIMITS.conditions,
      DIALOGUE_CONDITION_OPS,
    );
    checkFlagList(
      choice.effects,
      join(at, "effects"),
      problems,
      DIALOGUE_LIMITS.effects,
      DIALOGUE_EFFECT_OPS,
    );
  });
}

/** `next` is a node id or null. */
function checkNext(
  next: unknown,
  path: string,
  ids: ReadonlySet<string>,
  problems: ValidationProblem[],
): void {
  if (next === null) return;
  if (next === undefined) {
    problems.push({ path, message: "expected a node id or null (a node needs choices or next)" });
  } else if (typeof next !== "string" || !ids.has(next)) {
    problems.push({ path, message: `no node "${String(next)}"` });
  }
}

/** An optional list of conditions or effects. */
function checkFlagList(
  value: unknown,
  path: string,
  problems: ValidationProblem[],
  max: number,
  ops: readonly string[],
): void {
  if (value === undefined || !checkList(value, path, problems, max)) return;
  value.forEach((entry, index) => {
    const at = join(path, index);
    if (!checkRecord(entry, at, problems)) return;
    checkKeys(entry, FLAG_KEYS, at, problems);
    checkFlagName(entry.flag, join(at, "flag"), problems);
    if (entry.scope !== undefined) {
      checkEnum(entry.scope, join(at, "scope"), problems, ["world", "player"]);
    }
    checkEnum(entry.op, join(at, "op"), problems, ops);
    checkNumber(entry.value, join(at, "value"), problems, INT32_MIN, INT32_MAX, true);
  });
}
