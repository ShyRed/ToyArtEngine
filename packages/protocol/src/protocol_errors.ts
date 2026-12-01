/**
 * The protocol codegen error catalog (TAE82xx): TAE8201 for a breaking change at the same
 * `protocolVersion` (M09 contract §13) and TAE8202 for an invalid Game protocol schema (M10
 * contract §15.1). Both are printed by the codegen CLIs (`protocol/codegen.ts`, `game_codegen.ts`).
 * Docs: docs/errors.md.
 *
 * @module
 */

import { defineErrors, errorTemplate } from "@toyart/core";

/** The catalog templates. */
export const codegenErrorTemplates = {
  breakingProtocolChange: errorTemplate<{ version: number; changes: readonly string[] }>()({
    code: "TAE8201",
    title: "Breaking protocol change without a version bump",
    level: "error",
    what: (p) =>
      `The protocol schema breaks protocol version ${p.version}: ${p.changes.join("; ")}.`,
    why: () =>
      "Clients and servers of the same protocolVersion must understand each other; only appending fields, messages, structs, enum values, Game Actions, events and Entity messages keeps that true.",
    fix: () =>
      "Undo the change, or bump protocolVersion in the schema and run the codegen again (`deno task codegen`).",
  }),
  gameProtocolInvalid: errorTemplate<{ schema: string; problems: readonly string[] }>()({
    code: "TAE8202",
    title: "Invalid Game protocol",
    level: "error",
    what: (p) => `The Game protocol ${p.schema} is invalid: ${p.problems.join("; ")}`,
    why: () =>
      "Game codegen only writes code for a schema that keeps the DSL rules: Game tags 10000-2147483647, no engine messages, a string key field per data table, scalar fields in server-visible Components.",
    fix: () =>
      "Fix every listed problem in the Game's protocol/schema.ts and run the codegen again.",
  }),
} as const;

/** Typed factories for every codegen error. */
export const codegenErrors = defineErrors(codegenErrorTemplates);
