/**
 * The `dialogue` Data Document (M16 contract §13.1): nodes with String Table keys, choices,
 * conditions on Flags and effects on Flags. File `content/dialogues/<name>.dialogue.json`, Asset
 * ID `dialogue.<name>`. Validated on import and on load (TAE9039).
 *
 * @module
 */

import type { FlagScope } from "../flags/flags_resource.ts";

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
